"""Repo Duel (PRD V3-01): the numbers code computes from an ArchitectureMap, and the checks on Auditor's verdict.

Auditor runs both on its own output and the Coordinator runs them again. `compute_metrics` is mirrored step for step by
`computeMapMetrics` in web/src/lib/duel.ts; shared/fixtures/duel-metrics.json pins both to the same hand-counted values.
"""

from collections.abc import Sequence
from typing import NamedTuple

from repocrew.lang import language_ok
from repocrew.models import ArchitectureMap, AuditReport, DuelMetrics, DuelVerdict, Excerpt, FileRef, Lang
from repocrew.validate import InvalidOutput, cited_refs, sanitize_text

# A 10-node, 24-edge map has far fewer simple cycles; the cap only bounds the work on a hostile map.
CYCLE_LIMIT = 1000
EVIDENCE_MAX = 5


def compute_metrics(map_: ArchitectureMap) -> DuelMetrics:
	"""PRD V3-01 numbers, recountable by hand from the map:

	- nodeCount: distinct node ids.
	- edgeCount: distinct (from, to) pairs whose two ends are nodes of the map. A second edge between the same two nodes
	  in the same direction, or an edge to a missing node, does not count. A self-loop counts.
	- couplingRatio: edgeCount / nodeCount rounded half up to 2 decimals (5/8 is 0.63), 0.0 without nodes. Integer
	  arithmetic, because Python's round() rounds half to even and JavaScript's Math.round rounds half up.
	- maxInDegree, maxOutDegree: over those edges, 0 without nodes.
	- cycleCount: simple directed cycles; a self-loop is one cycle and a -> b -> a is one. Stops at CYCLE_LIMIT.
	"""
	nodes = list(dict.fromkeys(node.id for node in map_.nodes))
	known = set(nodes)
	pairs = list(dict.fromkeys((edge.source, edge.target) for edge in map_.edges if edge.source in known and edge.target in known))
	successors: dict[str, list[str]] = {node: [] for node in nodes}
	in_degree = dict.fromkeys(nodes, 0)
	for source, target in pairs:
		successors[source].append(target)
		in_degree[target] += 1
	node_count, edge_count = len(nodes), len(pairs)
	return DuelMetrics(
		nodeCount=node_count,
		edgeCount=edge_count,
		couplingRatio=(edge_count * 200 + node_count) // (2 * node_count) / 100 if node_count else 0.0,
		maxInDegree=max(in_degree.values(), default=0),
		maxOutDegree=max((len(targets) for targets in successors.values()), default=0),
		cycleCount=count_cycles(nodes, successors),
	)


def count_cycles(nodes: list[str], successors: dict[str, list[str]]) -> int:
	"""Johnson (1975): every simple cycle is counted once, from its earliest node in `nodes`, among the nodes from there
	on, so the order does not change the count. A node that cannot lead back stays blocked after one visit."""
	count = 0
	for index, start in enumerate(nodes):
		allowed = set(nodes[index:])
		blocked: set[str] = set()
		blockers: dict[str, set[str]] = {node: set() for node in allowed}

		def unblock(node: str) -> None:
			blocked.discard(node)
			waiting, blockers[node] = blockers[node], set()
			for other in waiting:
				if other in blocked:
					unblock(other)

		def circuit(node: str) -> bool:
			nonlocal count
			closed = False
			blocked.add(node)
			for nxt in successors[node]:
				if count >= CYCLE_LIMIT:
					return closed
				if nxt not in allowed:
					continue
				if nxt == start:
					count += 1
					closed = True
				elif nxt not in blocked and circuit(nxt):
					closed = True
			if closed:
				unblock(node)
			else:
				for nxt in successors[node]:
					if nxt in allowed:
						blockers[nxt].add(node)
			return closed

		circuit(start)
		if count >= CYCLE_LIMIT:
			return CYCLE_LIMIT
	return count


class Side(NamedTuple):
	"""What one repository's evidence is checked against. Auditor has the map and audit; the Coordinator adds the
	analysis excerpts, which can only widen the line ranges V2 accepts, never the paths."""

	map: ArchitectureMap
	audit: AuditReport | None
	excerpts: Sequence[Excerpt] = ()


def validate_verdict(verdict: DuelVerdict, side_a: Side, side_b: Side, lang: Lang) -> DuelVerdict:
	"""PRD V3-01 on top of V1, V2 and V7. Each side's evidence keeps only paths that side's map and audit already cite (a
	path of the other repository goes like an invented one), loses line numbers no cited range or excerpt covers, and
	must keep at least one file. The summary loses URLs, links and code blocks and must be in `lang`."""
	summary = sanitize_text(verdict.summary)
	if not summary:
		raise InvalidOutput("the duel verdict has no summary")
	if not language_ok([summary], lang):
		raise InvalidOutput(f"duel verdict language does not match {lang}", retryable=True)
	evidence_a, evidence_b = _evidence(verdict.evidenceA, side_a), _evidence(verdict.evidenceB, side_b)
	if not evidence_a or not evidence_b:
		raise InvalidOutput("the duel verdict needs at least one cited file of each repository")
	return DuelVerdict(summary=summary, evidenceA=evidence_a, evidenceB=evidence_b)


def _evidence(refs: list[FileRef], side: Side) -> list[FileRef]:
	cited = cited_refs(side.map, side.audit)
	paths = {ref.path for ref in cited}
	windows: dict[str, list[tuple[int, int]]] = {}
	for ref in cited:
		if ref.startLine is not None and ref.endLine is not None:
			windows.setdefault(ref.path, []).append((ref.startLine, ref.endLine))
	for excerpt in side.excerpts:
		windows.setdefault(excerpt.path, []).append((excerpt.startLine, excerpt.endLine))
	kept: list[FileRef] = []
	for ref in refs:
		if ref.path not in paths:
			continue
		start = ref.startLine if ref.startLine is not None else ref.endLine
		end = ref.endLine if ref.endLine is not None else start
		inside = start is not None and 1 <= start <= end and any(low <= start and end <= high for low, high in windows.get(ref.path, []))
		checked = FileRef(path=ref.path, startLine=start, endLine=end) if inside else FileRef(path=ref.path)
		if checked not in kept:
			kept.append(checked)
	return kept[:EVIDENCE_MAX]
