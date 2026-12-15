import re
from collections.abc import Iterable
from dataclasses import dataclass, field
from pathlib import PurePosixPath
from typing import Generic, TypeVar

from repocrew.lang import language_ok
from repocrew.models import (
	ArchitectureMap,
	AuditReport,
	ErrorCode,
	Excerpt,
	FileRef,
	Lang,
	RepoSnapshot,
)

Localized = TypeVar("Localized", ArchitectureMap, AuditReport)

# A URL is the scheme (or `www.`) plus RFC 3986 ASCII characters only, so it stops at CJK text, full-width punctuation,
# quotes and backticks instead of eating the rest of the sentence. `*` also catches a bare `https://` or `www.`.
URL_CHARS = r"[A-Za-z0-9\-._~:/?#\[\]@!$&()*+,;=%]"
URL_START = r"(?:https?://|www\.)"
_URL = re.compile(rf"{URL_START}{URL_CHARS}*", re.IGNORECASE)
_WRAPPED_URL = re.compile(rf"`{URL_START}{URL_CHARS}*`|\({URL_START}{URL_CHARS}*\)|<{URL_START}{URL_CHARS}*>", re.IGNORECASE)
# Labels up to 200 and targets up to 500 characters, on one line; the stream cleaner holds text back on the same bounds.
LINK_LABEL_MAX, LINK_TARGET_MAX = 200, 500
MARKDOWN_LINK = re.compile(rf"!?\[([^\]\n]{{0,{LINK_LABEL_MAX}}})\]\(([^)\n]{{0,{LINK_TARGET_MAX}}})\)")
_DANGLING_LINK = re.compile(rf"!?\[([^\]\n]{{0,{LINK_LABEL_MAX}}})\]\([^)\n]{{0,{LINK_TARGET_MAX}}}(?=\n|\Z)")
_URL_TAIL = ".,;:!?)"
_CODE_FENCE = re.compile(r"```.*?(?:```|$)", re.DOTALL)
_SPACES = re.compile(r"[ \t]{2,}")
_LOCALIZED_FIELDS = {
	"nodes": ("label", "summary"),
	"edges": ("label",),
	"tour": ("title", "narration"),
	"findings": ("title", "detail"),
}


# What counts as source code: Scout's repo_no_code check and the size tier of a map (V4) both use it.
DOC_EXTENSIONS = frozenset({".md", ".mdx", ".txt", ".rst", ".adoc", ".json", ".yaml", ".yml", ".toml", ".csv"})
TINY_CODE_FILES = 2


def is_code(path: str) -> bool:
	suffix = PurePosixPath(path).suffix.lower()
	return bool(suffix) and suffix not in DOC_EXTENSIONS


def is_tiny(snapshot: RepoSnapshot) -> bool:
	"""1 or 2 source files, like a single-file Fetch.ai hackathon agent: its map splits a file by responsibility."""
	return sum(is_code(path) for path in snapshot.citablePaths) <= TINY_CODE_FILES


class InvalidOutput(Exception):
	code: ErrorCode = "llm_invalid_output"

	def __init__(self, reason: str, retryable: bool = False):
		super().__init__(reason)
		self.retryable = retryable


@dataclass(frozen=True)
class Repaired(Generic[Localized]):
	value: Localized
	notes: list[str] = field(default_factory=list)


def _drop_bare_url(match: re.Match) -> str:
	"""Removes the URL but gives back trailing sentence punctuation, and a `)` that closes a parenthesis outside the URL."""
	url, kept = match.group(0), ""
	scheme = len(re.match(URL_START, url, re.IGNORECASE).group(0))
	while len(url) > scheme and url[-1] in _URL_TAIL and not (url[-1] == ")" and url.count("(") >= url.count(")")):
		url, kept = url[:-1], url[-1] + kept
	return kept


def strip_links(text: str) -> str:
	"""V7: no URL survives. A Markdown link keeps its words (also when its line ends before it closes); a URL inside
	backticks, parentheses or angle brackets leaves with its wrapper, so code spans stay paired; a bare URL leaves alone."""
	text = MARKDOWN_LINK.sub(r"\1", text)
	text = _DANGLING_LINK.sub(r"\1", text)
	text = _WRAPPED_URL.sub("", text)
	return _URL.sub(_drop_bare_url, text)


def sanitize_text(text: str) -> str:
	text = _CODE_FENCE.sub("", text)
	text = strip_links(text)
	return _SPACES.sub(" ", text).strip()


def localized_texts(value: ArchitectureMap | AuditReport) -> dict[str, str]:
	data = value.dict()
	texts = {"headline": data["headline"]}
	for collection, names in _LOCALIZED_FIELDS.items():
		for index, item in enumerate(data.get(collection, [])):
			for name in names:
				texts[f"{collection}.{index}.{name}"] = item[name]
	return texts


def with_texts(value: Localized, texts: dict[str, str]) -> Localized:
	if texts.keys() != localized_texts(value).keys():
		raise InvalidOutput("localized keys differ from the source structure", retryable=True)
	data = value.dict()
	for path, text in texts.items():
		*parents, leaf = path.split(".")
		target = data
		for part in parents:
			target = target[int(part)] if isinstance(target, list) else target[part]
		target[leaf] = text
	return type(value).parse_obj(data)


def checked_texts(texts: dict[str, str], keys: Iterable[str], lang: Lang) -> dict[str, str]:
	if texts.keys() != set(keys):
		raise InvalidOutput("localized keys differ from the source structure", retryable=True)
	cleaned = {path: sanitize_text(text) for path, text in texts.items()}
	if not language_ok(cleaned.values(), lang):
		raise InvalidOutput(f"output language does not match {lang}", retryable=True)
	return cleaned


def localize(source: Localized, texts: dict[str, str], lang: Lang) -> Localized:
	return with_texts(source, checked_texts(texts, localized_texts(source).keys(), lang))


def repair_map(value: ArchitectureMap, snapshot: RepoSnapshot, lang: Lang) -> Repaired[ArchitectureMap]:
	value = _clean_texts(value, lang)
	_require_unique("node", [node.id for node in value.nodes])
	_require_unique("edge", [edge.id for edge in value.edges])
	notes: list[str] = []
	refs = _RefChecker(snapshot, notes)

	nodes = [node.copy(update={"files": refs.repair(node.files, f"node {node.id}")}) for node in value.nodes]
	edges = [edge.copy(update={"evidence": refs.repair(edge.evidence, f"edge {edge.id}")}) for edge in value.edges]

	for node in nodes:
		if not node.files:
			notes.append(f"step 2: dropped node {node.id}, no valid files left")
	nodes = [node for node in nodes if node.files]
	first_file = {node.id: node.files[0] for node in nodes}

	kept_edges = []
	for edge in edges:
		if edge.source not in first_file or edge.target not in first_file:
			notes.append(f"step 3: dropped edge {edge.id}, it points at a missing node")
			continue
		if not edge.evidence:
			notes.append(f"step 3: edge {edge.id} evidence backfilled from node {edge.source}")
			edge = edge.copy(update={"evidence": [first_file[edge.source]]})
		kept_edges.append(edge)
	edges = kept_edges
	edge_ids = {edge.id for edge in edges}

	tour = []
	for step in sorted(value.tour, key=lambda step: step.index):
		focus_nodes = [node_id for node_id in step.focusNodeIds if node_id in first_file]
		focus_edges = [edge_id for edge_id in step.focusEdgeIds if edge_id in edge_ids]
		if (focus_nodes, focus_edges) != (step.focusNodeIds, step.focusEdgeIds):
			notes.append(f"step 4: tour step {step.index} dropped stale focus ids")
		if not focus_nodes:
			raise InvalidOutput(f"tour step {step.index} has no focus node left")
		tour.append(step.copy(update={"focusNodeIds": focus_nodes, "focusEdgeIds": focus_edges}))

	repaired = value.copy(update={"nodes": nodes, "edges": edges, "tour": tour})
	_check_map_counts(repaired, snapshot)
	return Repaired(repaired, notes)


def repair_audit(value: AuditReport, snapshot: RepoSnapshot, lang: Lang) -> Repaired[AuditReport]:
	value = _clean_texts(value, lang)
	_require_unique("finding", [finding.id for finding in value.findings])
	notes: list[str] = []
	refs = _RefChecker(snapshot, notes)

	findings = [
		finding.copy(update={"evidence": refs.repair(finding.evidence, f"finding {finding.id}"), "nodeIds": []})
		for finding in value.findings
	]
	for finding in findings:
		if not finding.evidence:
			notes.append(f"step 2: dropped finding {finding.id}, no valid evidence left")
	findings = [finding for finding in findings if finding.evidence]

	types = {finding.type for finding in findings}
	if not 3 <= len(findings) <= 6 or types != {"highlight", "risk"}:
		raise InvalidOutput(f"audit needs 3 to 6 findings with at least one highlight and one risk, got {len(findings)}")
	return Repaired(value.copy(update={"findings": findings}), notes)


def backfill_node_ids(audit: AuditReport, map_: ArchitectureMap) -> AuditReport:
	node_files = {node.id: [ref.path for ref in node.files] for node in map_.nodes}
	findings = [
		finding.copy(update={"nodeIds": _matching_nodes([ref.path for ref in finding.evidence], node_files)})
		for finding in audit.findings
	]
	return audit.copy(update={"findings": findings})


def cited_refs(map_: ArchitectureMap, audit: AuditReport | None) -> list[FileRef]:
	refs = [ref for node in map_.nodes for ref in node.files]
	refs += [ref for edge in map_.edges for ref in edge.evidence]
	if audit:
		refs += [ref for finding in audit.findings for ref in finding.evidence]
	return refs


def cited_paths(map_: ArchitectureMap, audit: AuditReport | None) -> set[str]:
	return {ref.path for ref in cited_refs(map_, audit)}


def _matching_nodes(evidence: list[str], node_files: dict[str, list[str]]) -> list[str]:
	exact = [node_id for node_id, files in node_files.items() if set(files) & set(evidence)]
	if exact:
		return exact
	best, matches = 0, []
	for node_id, files in node_files.items():
		depth = max(_shared_dirs(path, file) for path in evidence for file in files)
		if depth > best:
			best, matches = depth, [node_id]
		elif depth == best and depth > 0:
			matches.append(node_id)
	return matches


def _shared_dirs(a: str, b: str) -> int:
	depth = 0
	for left, right in zip(PurePosixPath(a).parent.parts, PurePosixPath(b).parent.parts):
		if left != right:
			break
		depth += 1
	return depth


class _RefChecker:
	def __init__(self, snapshot: RepoSnapshot, notes: list[str]):
		self.citable = set(snapshot.citablePaths)
		self.excerpts: dict[str, list[Excerpt]] = {}
		for excerpt in snapshot.excerpts:
			self.excerpts.setdefault(excerpt.path, []).append(excerpt)
		self.notes = notes

	def repair(self, refs: Iterable[FileRef], owner: str) -> list[FileRef]:
		kept = []
		for ref in refs:
			if ref.path not in self.citable:
				self.notes.append(f"step 1: {owner} dropped uncitable path {ref.path}")
				continue
			if (ref.startLine is not None or ref.endLine is not None) and not self._inside_excerpt(ref):
				self.notes.append(f"step 1: {owner} lost line numbers on {ref.path}")
				ref = FileRef(path=ref.path)
			kept.append(ref)
		return kept

	def _inside_excerpt(self, ref: FileRef) -> bool:
		start = ref.startLine if ref.startLine is not None else ref.endLine
		end = ref.endLine if ref.endLine is not None else start
		return 1 <= start <= end and any(
			excerpt.startLine <= start and end <= excerpt.endLine for excerpt in self.excerpts.get(ref.path, [])
		)


def _clean_texts(value: Localized, lang: Lang) -> Localized:
	texts = localized_texts(value)
	return with_texts(value, checked_texts(texts, texts.keys(), lang))


def _require_unique(kind: str, ids: list[str]) -> None:
	if len(ids) != len(set(ids)):
		raise InvalidOutput(f"duplicate {kind} ids", retryable=True)


def _check_map_counts(value: ArchitectureMap, snapshot: RepoSnapshot) -> None:
	if is_tiny(snapshot):
		# One file split into modules: a lone module needs no connection, two or more need at least one.
		min_nodes, min_edges = 1, 1 if len(value.nodes) > 1 else 0
	else:
		min_nodes, min_edges = (3, 2) if snapshot.coverage.keptFiles < 15 else (5, 4)
	if not min_nodes <= len(value.nodes) <= 10:
		raise InvalidOutput(f"map needs {min_nodes} to 10 nodes, got {len(value.nodes)}")
	if not min_edges <= len(value.edges) <= 24:
		raise InvalidOutput(f"map needs {min_edges} to 24 edges, got {len(value.edges)}")
	if sorted(step.index for step in value.tour) != [1, 2, 3, 4, 5]:
		raise InvalidOutput("tour needs exactly 5 steps numbered 1 to 5")
