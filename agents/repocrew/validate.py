import re
from collections import Counter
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
_CODE_SPAN = re.compile(r"`[^`\n]+`")
# The translatable fields of each list, keyed by the field that identifies an item: an item's text is found by its id
# (a tour step's index), never by its position in the list.
_LOCALIZED_FIELDS = {
	"nodes": ("node", "id", ("label", "summary")),
	"edges": ("edge", "id", ("label",)),
	"tour": ("tour step", "index", ("title", "narration")),
	"findings": ("finding", "id", ("title", "detail")),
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


def _text_slots(data: dict) -> dict[str, tuple[dict, str]]:
	"""Each text field as key -> (the item that holds it, field name). A key names its item by id, as in
	`findings.<id>.detail` or `tour.<index>.title`, so a text can only ever land on that one item. Ids must be unique."""
	slots = {"headline": (data, "headline")}
	for collection, (kind, id_field, names) in _LOCALIZED_FIELDS.items():
		for item in data.get(collection, []):
			for name in names:
				key = f"{collection}.{item[id_field]}.{name}"
				if key in slots:
					raise InvalidOutput(f"duplicate {kind} ids", retryable=True)
				slots[key] = (item, name)
	return slots


def localized_texts(value: ArchitectureMap | AuditReport) -> dict[str, str]:
	return {key: item[name] for key, (item, name) in _text_slots(value.dict()).items()}


def with_texts(value: Localized, texts: dict[str, str]) -> Localized:
	data = value.dict()
	slots = _text_slots(data)
	if texts.keys() != slots.keys():
		raise InvalidOutput("localized keys differ from the source structure", retryable=True)
	for key, text in texts.items():
		item, name = slots[key]
		item[name] = text
	return type(value).parse_obj(data)


def aligned_texts(source: dict[str, str], translated: Iterable[tuple[str, str]], lang: Lang) -> dict[str, str]:
	"""Binds each translation to its source text by id. An item (a node, edge, tour step or finding) keeps all its source
	texts when the output misses or repeats the id of one of them, or when a translation lost a code span of its source:
	the sign of a text written under another id. ASI:One's strict mode reorders the keys of an object, and with keys by
	list position the model moved every flask finding one place up. Ids the output invents are ignored. At least one
	text must be translated, and the translated ones must be in `lang`."""
	pairs = list(translated)
	seen = Counter(key for key, _ in pairs)
	offered = {key: sanitize_text(text) for key, text in pairs if seen[key] == 1}
	rejected = {_item(key) for key, original in source.items() if not _keeps_code_spans(original, offered.get(key, ""))}
	texts = {key: original if _item(key) in rejected else offered[key] for key, original in source.items()}
	translated_texts = [text for key, text in texts.items() if text != source[key]]
	if not translated_texts or not language_ok(translated_texts, lang):
		raise InvalidOutput(f"output language does not match {lang}", retryable=True)
	return texts


def localize(source: Localized, texts: dict[str, str], lang: Lang) -> Localized:
	return with_texts(source, aligned_texts(localized_texts(source), texts.items(), lang))


def _item(key: str) -> str:
	"""`findings.<id>.detail` -> `findings.<id>`: field names have no dot, so the last one ends the item's key."""
	return key.rsplit(".", 1)[0]


def _keeps_code_spans(source: str, translation: str) -> bool:
	return bool(translation) and set(_CODE_SPAN.findall(source)) <= set(_CODE_SPAN.findall(translation))


def repair_map(value: ArchitectureMap, snapshot: RepoSnapshot, lang: Lang) -> Repaired[ArchitectureMap]:
	value = _clean_texts(value, lang)  # also rejects duplicate node, edge and tour step ids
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
	value = _clean_texts(value, lang)  # also rejects duplicate finding ids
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
	texts = {key: sanitize_text(text) for key, text in localized_texts(value).items()}
	if not language_ok(texts.values(), lang):
		raise InvalidOutput(f"output language does not match {lang}", retryable=True)
	return with_texts(value, texts)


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
