"""Warm the preset repositories and Repo Duel pairs through the real pipeline before judges arrive (TASKS G-C).

Operator-only: nothing reaches it through the bridge. Scout, Architect and Auditor run in this process with the same
functions the agents run, and the LLM is ASI:One alone, with no fallback, so only ASI:One output is ever written.
English is generated first (baseLang en); the other languages are localized from it. Results go to the local cache in
--cache-dir and, unless --no-kv, to Cloudflare KV (two writes per analysis).

	agents/.venv/bin/python agents/scripts/warm_presets.py --cache-dir <dir> [--repos owner/name ...] [--langs en zh ...]
		[--duels] [--replace] [--no-kv] [--env-file agents/.env]

--replace deletes the local keys of each repository's current commit (and of its duel pairs) first, so everything is
generated again and the KV keys are overwritten. Anonymous GitHub allows 60 calls an hour; each repository needs 4.
"""

import argparse
import asyncio
import os
import sys
import time
from dataclasses import dataclass
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from dotenv import load_dotenv

from repocrew import architect, auditor, scout
from repocrew.cache import LANGS, Cache, analysis_key, duel_key, kv_from_env, repo_key
from repocrew.coordinator import Orchestrator, Request, RunRegistry, Service
from repocrew.github import GitHub, Usage, parse_repo
from repocrew.limits import Limits
from repocrew.llm import LLM, endpoints_from_env
from repocrew.models import (
	Analysis,
	ArchitectResponse,
	AuditResponse,
	DuelApiRequest,
	DuelResponse,
	Lang,
	LocalizeResponse,
	RepoRef,
	RunRequest,
	ScoutResponse,
)

PRESETS = ("fetchai/uAgents", "pallets/flask", "honojs/hono", "umami-software/umami")
# The same pairs as DUEL_PRESETS in web/src/lib/duel.ts; a test keeps the two lists equal.
DUEL_PRESETS = (("pallets/flask", "honojs/hono"), ("fetchai/uAgents", "pallets/flask"), ("honojs/hono", "umami-software/umami"))
ATTEMPTS = 2
# No visitor is waiting, so a slow answer may finish instead of being cut off.
WARM_TIMEOUTS = {"scout": 60.0, "architect": 120.0, "auditor": 60.0}
ADDRESSES = {name: f"warm:{name}" for name in ("coordinator", "scout", "architect", "auditor")}


@dataclass
class Row:
	target: str
	lang: Lang
	ok: bool
	detail: str
	seconds: float


def local_specialists(github: GitHub, llm: LLM) -> Request:
	"""The specialists' own handlers, called in this process instead of over uAgents messages."""

	async def request(stage, message, response_type):
		if response_type is ScoutResponse:
			return await scout.answer(github, message)
		if response_type is ArchitectResponse:
			return await architect.answer_map(llm, message)
		if response_type is AuditResponse:
			return await auditor.answer_audit(llm, message)
		if response_type is LocalizeResponse:
			return await architect.answer_localize(llm, message)
		if response_type is DuelResponse:
			return await auditor.answer_duel(llm, message)
		raise TypeError(f"no local specialist answers {response_type.__name__}")

	return request


def forget(cache: Cache, repo: RepoRef, sha: str) -> list[str]:
	"""--replace: this commit's analyses in every language, its structure, snapshot and latest pointers, one file each."""
	name = repo_key(repo)
	keys = [analysis_key(repo, sha, lang) for lang in LANGS] + [f"structure:{name}@{sha}", f"snapshot:{name}@{sha}"] + [f"latest:{name}:{lang}" for lang in LANGS]
	removed = []
	for key in keys:
		path = cache.path(key)
		if path.is_file():
			path.unlink()
			removed.append(key)
	return removed


def problems(analysis: Analysis | None) -> str | None:
	if analysis is None:
		return "no analysis"
	if analysis.status != "done":
		return f"status {analysis.status}"
	providers = {stage.stage: stage.provider for stage in analysis.stages if stage.status == "done" and stage.stage != "scout"}
	if any(provider != "asi-one" for provider in providers.values()):
		return f"providers {providers}"
	return None


async def finished(service: Service, request: RunRequest, client: str) -> tuple[Analysis | None, str | None]:
	response = await service.request_run(request, client)
	if response.analysis or not response.runId:
		return response.analysis, response.error
	await service.drain()
	last = service.registry.get(response.runId).events[-1]
	return last.analysis, last.error


async def warm_repo(service: Service, name: str, langs: list[Lang], replace: bool) -> list[Row]:
	repo = parse_repo(name)
	sha = await service.github.resolve_head(repo, Usage())
	service.cache.put_head(repo, sha)
	if replace:
		forget(service.cache, repo, sha)
	rows = []
	for lang in ["en", *(lang for lang in langs if lang != "en")]:
		started, failures = time.monotonic(), []
		for _ in range(ATTEMPTS):
			analysis, error = await finished(service, RunRequest(repo=name, lang=lang, sha=sha), f"warm:{name}")
			if analysis is not None and analysis.status == "partial":
				analysis, error = await finished(service, RunRequest(repo=name, lang=lang, sha=sha, retry="auditor"), f"warm:{name}")
			if analysis is not None and problems(analysis) is None:
				break
			failures.append(error or problems(analysis))
		ok = analysis is not None and problems(analysis) is None
		detail = f"{len(analysis.map.nodes)} nodes, {len(analysis.audit.findings)} findings" if ok else failures[-1]
		if ok and failures:
			detail += f" (attempt {len(failures) + 1}; earlier: {', '.join(failures)})"
		rows.append(Row(f"{name}@{sha[:7]}", lang, ok, detail, round(time.monotonic() - started, 1)))
		if lang == "en" and not rows[-1].ok:
			break  # without the English base there is nothing to localize
	return rows


async def warm_duel(service: Service, first: str, second: str, lang: Lang) -> Row:
	started, detail, ok = time.monotonic(), "not run", False
	for _ in range(ATTEMPTS):
		response = await service.request_duel(DuelApiRequest(a=first, b=second, lang=lang), f"warm:{first}:{second}")
		if not response.runId:
			detail = response.error or "refused"
			continue
		await service.drain()
		duel = service.registry.get(response.runId).events[-1].duel
		ok = duel is not None and duel.status == "done" and duel.stage is not None and duel.stage.provider == "asi-one"
		detail = "verdict cached" if ok else (duel.stage.error if duel and duel.stage else "failed")
		if ok:
			break
	return Row(f"{first} vs {second}", lang, ok, detail, round(time.monotonic() - started, 1))


async def warm(service: Service, repos: list[str], langs: list[Lang], duels: bool, replace: bool) -> list[Row]:
	rows: list[Row] = []
	for name in repos:
		rows += await warm_repo(service, name, langs, replace)
	if duels:
		chosen = {repo_key(parse_repo(name)) for name in repos}
		for first, second in DUEL_PRESETS:
			if not {repo_key(parse_repo(first)), repo_key(parse_repo(second))} <= chosen:
				continue
			for lang in langs:
				if replace:
					a, b = (service.cache.get_latest(parse_repo(name), lang) for name in (first, second))
					if a and b:
						service.cache.path(duel_key(a.repo, b.repo, lang)).unlink(missing_ok=True)
				rows.append(await warm_duel(service, first, second, lang))
	return rows


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
	parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
	parser.add_argument("--cache-dir", type=Path, required=True, help="the Coordinator cache to fill, e.g. the production REPOCREW_CACHE_DIR")
	parser.add_argument("--repos", nargs="+", default=list(PRESETS), help="owner/name of each repository (default: the 4 presets)")
	parser.add_argument("--langs", nargs="+", default=list(LANGS), choices=LANGS)
	parser.add_argument("--duels", action="store_true", help="also warm every DUEL_PRESETS pair whose two repositories are in --repos")
	parser.add_argument("--replace", action="store_true", help="delete the local keys of the current commit first and generate everything again")
	parser.add_argument("--no-kv", action="store_true", help="write the local cache only")
	parser.add_argument("--env-file", type=Path, default=Path(__file__).resolve().parent.parent / ".env")
	args = parser.parse_args(argv)
	if any(parse_repo(name) is None for name in args.repos):
		parser.error("every --repos entry must be owner/name or a GitHub URL")
	return args


async def main(argv: list[str] | None = None) -> int:
	args = parse_args(argv)
	load_dotenv(args.env_file, override=False)
	primary, _ = endpoints_from_env()
	llm = LLM(primary, None)
	github = GitHub(os.environ.get("GITHUB_TOKEN", "").strip() or None)
	cache = Cache(args.cache_dir, kv=None if args.no_kv else kv_from_env("prod"))
	service = Service(cache, github, Orchestrator(local_specialists(github, llm), WARM_TIMEOUTS), RunRegistry(ADDRESSES), Limits())
	try:
		rows = await warm(service, args.repos, args.langs, args.duels, args.replace)
	finally:
		await llm.aclose()
		await github.aclose()
		if cache.kv:
			await cache.kv.aclose()
	for row in rows:
		print(f"{'ok  ' if row.ok else 'FAIL'}  {row.target:<48} {row.lang}  {row.seconds:>6} s  {row.detail}")
	return 0 if rows and all(row.ok for row in rows) else 1


if __name__ == "__main__":
	raise SystemExit(asyncio.run(main()))
