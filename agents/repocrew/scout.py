import argparse
import asyncio
import json
import os
import re
import tomllib
from collections import Counter
from datetime import datetime, timezone
from pathlib import PurePosixPath

from uagents import Agent, Context, Protocol

from repocrew.ask import SCOUT_EXTRA_FILES, AskDesk
from repocrew.cache import Cache
from repocrew.config import Settings, load_settings, use_certifi_ca_bundle
from repocrew.github import GitHub, GithubError, TreeEntry, Usage, check_repo
from repocrew.llm import LLM, endpoints_from_env
from repocrew.models import (
	MAX_CITABLE_PATHS,
	MAX_CITABLE_PATHS_JSON_BYTES,
	MAX_EXCERPT_FILES,
	MAX_EXCERPT_JSON_BYTES,
	MAX_EXCERPT_LINES,
	MAX_EXCERPTS_TOTAL_JSON_BYTES,
	MAX_TREE_SUMMARY_JSON_BYTES,
	Analysis,
	AskChunk,
	AskRequest,
	Coverage,
	Excerpt,
	GraphNode,
	GithubUsage,
	RepoMeta,
	RepoRef,
	RepoSnapshot,
	ScoutRequest,
	ScoutResponse,
	json_bytes,
)
from repocrew.lang import stage_line
from repocrew.runtime import specialist_agent, use_fresh_event_loop

IGNORED_DIRS = frozenset({"node_modules", "vendor", "dist", "build", "out", "target", ".next", "coverage", "__pycache__"})
LOCKFILES = frozenset({"pnpm-lock.yaml", "package-lock.json", "yarn.lock", "Cargo.lock", "poetry.lock", "go.sum"})
BINARY_EXTENSIONS = frozenset(
	{
		".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".ico", ".bmp", ".tif", ".tiff", ".svg", ".psd", ".ai",
		".mp3", ".wav", ".ogg", ".flac", ".m4a", ".mp4", ".mov", ".avi", ".webm", ".mkv",
		".woff", ".woff2", ".ttf", ".otf", ".eot",
		".zip", ".gz", ".tgz", ".tar", ".bz2", ".xz", ".7z", ".rar", ".jar", ".war",
		".exe", ".dll", ".so", ".dylib", ".bin", ".o", ".a", ".class", ".pyc", ".wasm",
		".pdf", ".db", ".sqlite", ".parquet",
	}
)
DOC_EXTENSIONS = frozenset({".md", ".mdx", ".txt", ".rst", ".adoc", ".json", ".yaml", ".yml", ".toml", ".csv"})
MANIFESTS = (
	"package.json", "pnpm-workspace.yaml", "pyproject.toml", "setup.py", "requirements.txt", "Cargo.toml", "go.mod",
	"pom.xml", "build.gradle", "build.gradle.kts", "Gemfile", "composer.json", "Dockerfile", "docker-compose.yml",
)
ENTRY_STEMS = frozenset({"main", "index", "app", "server", "cli"})
TEST_FILE = re.compile(r"(^test_.*\.py$|_test\.(py|go)$|\.(test|spec)\.[a-z]+$|^conftest\.py$)")
MARKUP_EXTENSIONS = frozenset({".html", ".htm", ".css", ".scss", ".sass", ".less"})
PERIPHERAL_DIRS = frozenset(
	{"test", "tests", "__tests__", "spec", "specs", "example", "examples", "docs", "doc", "fixtures", "benchmark", "benchmarks", "e2e"}
)
MAX_FILE_BYTES = 512 * 1024
MIN_CODE_FILES = 3
PICKS = {"manifest": 4, "readme": 1, "entry": 8, "config": 4}
FETCH_CONCURRENCY = 16
TREE_FOLD_DEPTHS = (3, 2, 1)


def depth(path: str) -> int:
	return path.count("/")


def is_kept(entry: TreeEntry) -> bool:
	path = PurePosixPath(entry.path)
	if IGNORED_DIRS & set(path.parts[:-1]) or path.name in LOCKFILES:
		return False
	if path.name.endswith(".min.js") or path.suffix.lower() in BINARY_EXTENSIONS:
		return False
	return entry.size <= MAX_FILE_BYTES


def is_code(path: str) -> bool:
	suffix = PurePosixPath(path).suffix.lower()
	return bool(suffix) and suffix not in DOC_EXTENSIONS


def is_peripheral(path: str) -> bool:
	pure = PurePosixPath(path)
	dirs = {part.lower() for part in pure.parts[:-1]}
	if PERIPHERAL_DIRS & dirs or any(part.endswith(("-tests", "_tests")) for part in dirs):
		return True
	return bool(TEST_FILE.search(pure.name.lower()))


def shallow_first(paths) -> list[str]:
	return sorted(paths, key=lambda path: (is_peripheral(path), depth(path), path))


def central(paths: list[str]) -> list[str]:
	return [path for path in paths if not is_peripheral(path)] or paths


def manifest_candidates(paths: list[str]) -> list[str]:
	return central(shallow_first(path for path in paths if PurePosixPath(path).name in MANIFESTS))[: PICKS["manifest"]]


def readme_candidates(paths: list[str]) -> list[str]:
	return [path for path in paths if depth(path) == 0 and PurePosixPath(path).stem.lower() == "readme"][: PICKS["readme"]]


def declared_entries(manifest_path: str, text: str) -> list[str]:
	base = PurePosixPath(manifest_path).parent
	name = PurePosixPath(manifest_path).name
	targets: list[str] = []
	try:
		if name == "package.json":
			data = json.loads(text)
			for key in ("main", "module", "bin", "exports"):
				targets += _strings(data.get(key))
		elif name in ("pyproject.toml", "Cargo.toml"):
			data = tomllib.loads(text)
			scripts = {**data.get("project", {}).get("scripts", {}), **data.get("tool", {}).get("poetry", {}).get("scripts", {})}
			for spec in scripts.values():
				module = spec.split(":")[0].replace(".", "/")
				targets += [f"{module}.py", f"src/{module}.py", f"{module}/__init__.py", f"src/{module}/__init__.py"]
			targets += [item.get("path", "") for item in data.get("bin", [])]
			targets.append(data.get("lib", {}).get("path", ""))
	except (ValueError, AttributeError, TypeError):
		return []
	return [str(base / target.removeprefix("./")) for target in targets if target]


def _strings(value) -> list[str]:
	if isinstance(value, str):
		return [value]
	if isinstance(value, dict):
		return [text for item in value.values() for text in _strings(item)]
	if isinstance(value, list):
		return [text for item in value for text in _strings(item)]
	return []


def conventional_entries(code_paths: list[str]) -> list[str]:
	def is_entry(path: str) -> bool:
		pure = PurePosixPath(path)
		parts = pure.parts
		if pure.suffix.lower() in MARKUP_EXTENSIONS:
			return False
		return (
			pure.stem in ENTRY_STEMS
			or pure.name == "__main__.py"
			or (len(parts) == 3 and parts[0] == "cmd" and parts[2] == "main.go")
			or path in ("src/main.rs", "src/lib.rs")
		)

	return central(shallow_first(path for path in code_paths if is_entry(path)))


def structure_candidates(paths: list[str]) -> list[str]:
	def is_structure(path: str) -> bool:
		name = PurePosixPath(path).name.lower()
		return "route" in name or name.endswith(".prisma") or name == "schema.sql" or name.startswith("openapi.")

	return [path for path in shallow_first(paths) if is_structure(path) and not is_peripheral(path)][: PICKS["config"]]


def core_candidates(code: list[TreeEntry]) -> list[str]:
	code = [entry for entry in code if PurePosixPath(entry.path).suffix.lower() not in MARKUP_EXTENSIONS]
	code = [entry for entry in code if not is_peripheral(entry.path)] or code
	dirs = Counter(str(PurePosixPath(entry.path).parent) for entry in code)
	ranked = [
		[entry.path for entry in sorted(code, key=lambda e: -e.size) if str(PurePosixPath(entry.path).parent) == directory]
		for directory, _ in dirs.most_common(3)
	]
	picks = []
	for row in range(max((len(group) for group in ranked), default=0)):
		picks += [group[row] for group in ranked if row < len(group)]
	return picks


def trimmed(text: str, max_lines: int, budget: int) -> tuple[str, int]:
	lines = text.splitlines()[:max_lines]
	while lines and json_bytes("\n".join(lines)) > budget:
		lines.pop()
	return "\n".join(lines), len(lines)


def build_excerpts(candidates: list[tuple[str, str]], sources: dict[str, str]) -> list[Excerpt]:
	excerpts: list[Excerpt] = []
	spent = 0
	for path, reason in candidates:
		text = sources.get(path)
		if text is None or len(excerpts) == MAX_EXCERPT_FILES:
			continue
		budget = min(MAX_EXCERPT_JSON_BYTES, MAX_EXCERPTS_TOTAL_JSON_BYTES - spent)
		content, line_count = trimmed(text, MAX_EXCERPT_LINES, budget)
		if line_count == 0:
			continue
		excerpts.append(Excerpt(path=path, startLine=1, endLine=line_count, content=content, reason=reason))
		spent += json_bytes(content)
	return excerpts


def citable_paths(kept: list[str], first: list[str]) -> list[str]:
	groups: dict[str, list[str]] = {}
	for path in shallow_first(set(kept) - set(first)):
		groups.setdefault(PurePosixPath(path).parts[0] if depth(path) else "", []).append(path)
	ordered = list(dict.fromkeys(first))
	queues = list(groups.values())
	while queues:
		ordered += [queue.pop(0) for queue in queues]
		queues = [queue for queue in queues if queue]

	chosen: list[str] = []
	size = 2
	for path in ordered[:MAX_CITABLE_PATHS]:
		cost = json_bytes(path) + (2 if chosen else 0)
		if size + cost > MAX_CITABLE_PATHS_JSON_BYTES:
			break
		chosen.append(path)
		size += cost
	return chosen


def tree_summary(kept: list[str]) -> str:
	for fold in TREE_FOLD_DEPTHS:
		counts: dict[str, int] = {}
		for path in sorted(kept):
			parts = path.split("/")
			key = "/".join(parts[:fold]) + "/" if len(parts) > fold else path
			counts[key] = counts.get(key, 0) + 1
		lines = [f"{key} ({count} files)" if key.endswith("/") else key for key, count in counts.items()]
		summary = "\n".join(lines)
		if json_bytes(summary) <= MAX_TREE_SUMMARY_JSON_BYTES:
			return summary
	return trimmed(summary, len(lines), MAX_TREE_SUMMARY_JSON_BYTES)[0]


def decode(body: bytes | None) -> str | None:
	if body is None or b"\x00" in body:
		return None
	return body.decode("utf-8", errors="ignore")


async def scout(github: GitHub, repo: RepoRef, sha: str) -> RepoSnapshot:
	check_repo(repo)
	repo = RepoRef(owner=repo.owner.lower(), name=repo.name.lower())
	usage = Usage()
	meta, languages, tree = await asyncio.gather(
		github.repo_meta(repo, usage),
		github.languages(repo, usage),
		github.tree(repo, sha, usage),
	)
	owner, _, name = meta.full_name.partition("/")
	source = RepoRef(owner=owner, name=name)

	kept_entries = [entry for entry in tree.entries if is_kept(entry)]
	kept = [entry.path for entry in kept_entries]
	code_entries = [entry for entry in kept_entries if is_code(entry.path)]
	if not languages or len(code_entries) < MIN_CODE_FILES:
		raise GithubError("repo_no_code", f"{len(code_entries)} analyzable source files, languages {sorted(languages)}")

	semaphore = asyncio.Semaphore(FETCH_CONCURRENCY)

	async def fetch(paths: list[str], prefix_bytes: int | None) -> dict[str, str]:
		async def one(path: str) -> tuple[str, str | None]:
			async with semaphore:
				try:
					body = await github.raw(source, sha, path, prefix_bytes)
				except GithubError as error:
					if error.code != "github_unavailable":
						raise
					return path, None
			text = decode(body)
			if text is not None and prefix_bytes is not None and len(body) >= prefix_bytes:
				text = text.rpartition("\n")[0]
			return path, text

		return {path: text for path, text in await asyncio.gather(*(one(p) for p in paths)) if text is not None}

	manifests = manifest_candidates(kept)
	readmes = readme_candidates(kept)
	full, prefixed = await asyncio.gather(fetch(manifests, None), fetch(readmes, MAX_EXCERPT_JSON_BYTES))
	sources = full | prefixed

	code_paths = [entry.path for entry in code_entries]
	code_set = set(code_paths)
	declared = [path for manifest in manifests if manifest in sources for path in declared_entries(manifest, sources[manifest])]
	entries = list(dict.fromkeys(p for p in declared + conventional_entries(code_paths) if p in code_set))[: PICKS["entry"]]
	structure = [p for p in structure_candidates(kept) if p not in entries]
	taken = set(manifests + readmes + entries + structure)
	room = MAX_EXCERPT_FILES - len(taken)
	core = [p for p in core_candidates(code_entries) if p not in taken][: max(room, 0)]
	sources |= await fetch(entries + structure + core, MAX_EXCERPT_JSON_BYTES)

	attempted = len(manifests + readmes + entries + structure + core)
	if attempted and not sources:
		raise GithubError("github_unavailable", "could not read any source file from GitHub")

	candidates = (
		[(p, "manifest") for p in manifests]
		+ [(p, "readme") for p in readmes]
		+ [(p, "entry") for p in entries]
		+ [(p, "config") for p in structure]
		+ [(p, "core") for p in core]
	)
	excerpts = build_excerpts(candidates, sources)
	return RepoSnapshot(
		repo=RepoMeta(
			owner=repo.owner,
			name=repo.name,
			fullName=meta.full_name,
			commitSha=sha,
			defaultBranch=meta.default_branch,
			description=meta.description,
			stars=meta.stars,
		),
		languages=languages,
		citablePaths=citable_paths(kept, [e.path for e in excerpts]),
		treeSummary=tree_summary(kept),
		excerpts=excerpts,
		coverage=Coverage(totalFiles=len(tree.entries), keptFiles=len(kept), excerptFiles=len(excerpts), treeTruncated=tree.truncated),
		fetchedAt=datetime.now(timezone.utc).isoformat(timespec="seconds"),
		github=GithubUsage(restCalls=usage.rest_calls, rateLimitRemaining=usage.rate_limit_remaining),
	)


def extra_candidates(snapshot: RepoSnapshot, analysis: Analysis, node: GraphNode) -> list[str]:
	"""PRD V2-01: up to 5 more files from the node's own folders that no excerpt covers yet. Only CITABLE PATHS qualify,
	so the 8.2 tree filters (ignored folders, binaries, lock files) already apply, and every pick passes V1."""
	folders = {str(PurePosixPath(ref.path).parent) for ref in node.files}
	covered = {excerpt.path for excerpt in [*snapshot.excerpts, *analysis.excerpts]}
	near = [path for path in snapshot.citablePaths if path not in covered and str(PurePosixPath(path).parent) in folders]
	return sorted(near, key=lambda path: not is_code(path))[:SCOUT_EXTRA_FILES]


async def read_more(github: GitHub, snapshot: RepoSnapshot, analysis: Analysis, node: GraphNode) -> list[Excerpt]:
	"""Reads the extra files through the same raw client (host allowlist, same-host redirects, 512 KB cap). A file that
	fails is skipped; the answer then rests on the excerpts and tree that are already there."""
	owner, _, name = snapshot.repo.fullName.partition("/")
	source = RepoRef(owner=owner, name=name)
	paths = extra_candidates(snapshot, analysis, node)

	async def one(path: str) -> tuple[str, str | None]:
		try:
			body = await github.raw(source, snapshot.repo.commitSha, path, MAX_EXCERPT_JSON_BYTES)
		except GithubError:
			return path, None
		text = decode(body)
		if text is not None and len(body) >= MAX_EXCERPT_JSON_BYTES:
			text = text.rpartition("\n")[0]
		return path, text

	sources = {path: text for path, text in await asyncio.gather(*(one(path) for path in paths)) if text}
	return build_excerpts([(path, "core") for path in paths], sources)


def ask_llm() -> LLM | None:
	"""Scout answers follow-up questions too (PRD V2-01). Without an LLM key it still scouts, and asks fail cleanly."""
	try:
		return LLM(*endpoints_from_env())
	except RuntimeError:
		return None


def github_token(settings: Settings) -> str | None:
	token = os.environ.get("GITHUB_TOKEN", "").strip() or None
	if settings.profile == "prod" and not token:
		raise RuntimeError("GITHUB_TOKEN is required in the prod profile; Scout refuses to start without it")
	return token


def describe(snapshot: RepoSnapshot) -> str:
	repo, coverage = snapshot.repo, snapshot.coverage
	total = sum(snapshot.languages.values())
	top = ", ".join(f"{name} {size / total:.0%}" for name, size in sorted(snapshot.languages.items(), key=lambda kv: -kv[1])[:3])
	excerpt_bytes = sum(json_bytes(e.content) for e in snapshot.excerpts)
	return "\n".join(
		[
			f"{repo.fullName}@{repo.commitSha[:7]}  default branch {repo.defaultBranch}  stars {repo.stars}",
			f"languages: {top}",
			f"coverage: {coverage.keptFiles}/{coverage.totalFiles} files kept, {coverage.excerptFiles} read, tree truncated: {coverage.treeTruncated}",
			f"excerpts: {len(snapshot.excerpts)}/{MAX_EXCERPT_FILES} files, {excerpt_bytes}/{MAX_EXCERPTS_TOTAL_JSON_BYTES} JSON bytes, largest {max((json_bytes(e.content) for e in snapshot.excerpts), default=0)}/{MAX_EXCERPT_JSON_BYTES}",
			f"citablePaths: {len(snapshot.citablePaths)}/{MAX_CITABLE_PATHS} paths, {json_bytes(snapshot.citablePaths)}/{MAX_CITABLE_PATHS_JSON_BYTES} JSON bytes",
			f"treeSummary: {json_bytes(snapshot.treeSummary)}/{MAX_TREE_SUMMARY_JSON_BYTES} JSON bytes",
			f"scout REST calls: {snapshot.github.restCalls}, rate limit remaining: {snapshot.github.rateLimitRemaining}",
			"excerpt files: " + ", ".join(f"{e.path} ({e.reason})" for e in snapshot.excerpts),
		]
	)


async def run_cli(repo_arg: str, as_json: bool) -> int:
	owner, _, name = repo_arg.partition("/")
	github = GitHub(github_token(load_settings()))
	try:
		repo = RepoRef(owner=owner, name=name)
		sha = await github.resolve_head(repo, Usage())
		snapshot = await scout(github, repo, sha)
	except GithubError as error:
		print(json.dumps({"error": error.code, "detail": str(error), "retryAfterSec": error.retry_after_sec}))
		return 1
	finally:
		await github.aclose()
	print(snapshot.json() if as_json else describe(snapshot))
	return 0


def done_line(snapshot: RepoSnapshot, lang) -> str:
	language = max(snapshot.languages, key=snapshot.languages.get)
	share = snapshot.languages[language] / sum(snapshot.languages.values())
	entries = [e.path for e in snapshot.excerpts if e.reason == "entry"] or [e.path for e in snapshot.excerpts] or ["-"]
	return stage_line(
		"scout_done",
		lang,
		repo=snapshot.repo.fullName,
		sha=snapshot.repo.commitSha[:7],
		files=snapshot.coverage.totalFiles,
		language=language,
		share=f"{share:.0%}",
		entry=entries[0],
	)


async def answer(github: GitHub, request: ScoutRequest) -> ScoutResponse:
	try:
		snapshot = await scout(github, request.repo, request.sha)
	except GithubError as error:
		return ScoutResponse(runId=request.runId, error=error.code, lines=[])
	return ScoutResponse(runId=request.runId, snapshot=snapshot, lines=[done_line(snapshot, request.lang)])


def build_agent(settings: Settings) -> Agent:
	github = GitHub(github_token(settings))
	llm = ask_llm()
	desk = AskDesk("scout", Cache(settings.cache_dir), llm, lambda snapshot, analysis, node: read_more(github, snapshot, analysis, node))
	agent = specialist_agent("scout", settings)
	protocol = Protocol(name="repocrew-scout", version="1.0.0")

	@protocol.on_message(ScoutRequest, replies=ScoutResponse)
	async def handle(ctx: Context, sender: str, request: ScoutRequest) -> None:
		await ctx.send(sender, await answer(github, request))

	@protocol.on_message(AskRequest, replies=AskChunk)
	async def handle_ask(ctx: Context, sender: str, request: AskRequest) -> None:
		await ctx.send(sender, await desk.handle(request))

	@agent.on_event("shutdown")
	async def close(ctx: Context) -> None:
		await github.aclose()
		if llm:
			await llm.aclose()

	agent.include(protocol)
	return agent


def main() -> None:
	parser = argparse.ArgumentParser(description="Run the Scout agent, or scout one public GitHub repository with --repo.")
	parser.add_argument("--repo", help="owner/name; without it the Scout runs as a long-lived agent")
	parser.add_argument("--json", action="store_true", help="print the full RepoSnapshot as JSON")
	args = parser.parse_args()
	use_certifi_ca_bundle()
	if args.repo:
		raise SystemExit(asyncio.run(run_cli(args.repo, args.json)))
	use_fresh_event_loop()
	build_agent(load_settings()).run()


if __name__ == "__main__":
	main()
