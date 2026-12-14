import base64
import json
from pathlib import Path

import pytest
from uagents_core.envelope import Envelope
from uagents_core.identity import Identity

from repocrew.models import (
	CONTRACT_MODELS,
	MAX_AGENT_MESSAGE_BYTES,
	MAX_CITABLE_PATHS,
	MAX_CITABLE_PATHS_JSON_BYTES,
	MAX_EXCERPT_FILES,
	MAX_EXCERPT_JSON_BYTES,
	MAX_EXCERPT_LINES,
	MAX_EXCERPTS_TOTAL_JSON_BYTES,
	MAX_TREE_SUMMARY_JSON_BYTES,
	Analysis,
	ArchitectRequest,
	ArchitectResponse,
	AskAnswer,
	AskApiRequest,
	AskChunk,
	AskRequest,
	AskTurn,
	AuditRequest,
	AuditResponse,
	Coverage,
	DuelApiRequest,
	DuelRequest,
	DuelResponse,
	DuelVerdict,
	FileRef,
	EventsResponse,
	Excerpt,
	Finding,
	GithubUsage,
	GraphEdge,
	JobResponse,
	LocalizeRequest,
	LocalizeResponse,
	RepoMeta,
	RepoRef,
	RepoSnapshot,
	RunRequest,
	RunResponse,
	ScoutRequest,
	ScoutResponse,
	StageEvent,
	envelope_bytes,
	json_bytes,
)

FIXTURES = Path(__file__).resolve().parents[2] / "shared" / "fixtures"


def samples(snapshot: RepoSnapshot, analysis: Analysis) -> list:
	ref = RepoRef(owner="pallets", name="flask")
	events = json.loads((FIXTURES / "events" / "cold-start.en.json").read_text())
	map_, audit = analysis.map, analysis.audit
	return [
		ref,
		snapshot.repo,
		snapshot.excerpts[0],
		snapshot.coverage,
		snapshot.github,
		snapshot,
		analysis.scout,
		map_.nodes[0].files[0],
		map_.nodes[0],
		map_.edges[0],
		map_.tour[0],
		map_,
		audit.findings[0],
		audit,
		analysis.stages[0],
		analysis,
		*(StageEvent.parse_obj(event) for event in events),
		ScoutRequest(runId="r1", repo=ref, sha=snapshot.repo.commitSha, lang="en"),
		ScoutResponse(runId="r1", snapshot=snapshot, lines=["Read pallets/flask"]),
		ScoutResponse(runId="r1", error="repo_no_code", lines=[]),
		ArchitectRequest(runId="r1", snapshot=snapshot, lang="ja"),
		ArchitectResponse(runId="r1", map=map_, model="asi1-mini", provider="asi-one"),
		AuditRequest(runId="r1", snapshot=snapshot, lang="ko"),
		AuditResponse(runId="r1", error="llm_invalid_output", model="llama-fallback", provider="fallback"),
		LocalizeRequest(runId="r2", target="map", fromLang="en", lang="zh", texts={"headline": map_.headline}),
		LocalizeResponse(runId="r2", texts={"headline": "Flask"}, model="asi1-mini", provider="asi-one"),
		AskTurn(q="Where is routing?", a="In `sansio/app.py`."),
		AskRequest(runId="r3", repo=ref, sha=snapshot.repo.commitSha, lang="en", agent="architect", nodeId="app", question="Why?", history=[]),
		AskChunk(runId="r3", seq=0, text="Routing lives in", done=False),
		AskChunk(runId="r3", seq=1, text=" `src/flask/app.py`.", done=True, citations=[FileRef(path="src/flask/app.py", startLine=104, endLine=110)], excerpts=snapshot.excerpts[:1], model="asi1-mini", provider="asi-one"),
		AskAnswer(agent="scout", nodeId="app", text="Routing lives in `src/flask/app.py:104-110`.", citations=[FileRef(path="src/flask/app.py", startLine=104, endLine=110)], excerpts=snapshot.excerpts[:1], model="asi1-mini", provider="asi-one"),
		StageEvent(runId="r3", seq=4, stage="run", agentAddress="agent1qcoordinator", status="done", elapsedMs=4200, runStatus="done", answer=AskAnswer(agent="architect", text="See `src/flask/app.py`.", citations=[FileRef(path="src/flask/app.py")])),
		DuelVerdict(summary="Flask is flatter.", evidenceA=[map_.nodes[0].files[0]], evidenceB=[]),
		DuelRequest(runId="r4", mapA=map_, auditA=audit, mapB=map_, auditB=audit, lang="en"),
		DuelResponse(runId="r4", error="agent_timeout", model="asi1-mini", provider="asi-one"),
		RunRequest(repo="pallets/flask", lang="en", sha=snapshot.repo.commitSha, retry="auditor"),
		RunResponse(analysis=analysis, stale=True),
		RunResponse(error="client_rate_limited", retryAfterSec=412),
		EventsResponse(events=[StageEvent.parse_obj(events[0])], done=False),
		AskApiRequest(repo="pallets/flask", sha="abc", lang="zh", agent="auditor", question="Risks?", history=[]),
		DuelApiRequest(a="pallets/flask", b="honojs/hono", lang="ko"),
		JobResponse(runId="r5"),
	]


def test_every_contract_model_has_a_sample(flask_snapshot, flask_en):
	covered = {type(sample) for sample in samples(flask_snapshot, flask_en)}
	assert set(CONTRACT_MODELS) <= covered


def test_every_sample_round_trips_through_json(flask_snapshot, flask_en):
	for sample in samples(flask_snapshot, flask_en):
		wire = sample.model_dump_json()
		restored = type(sample).model_validate_json(wire)
		assert restored == sample
		assert restored.model_dump_json() == wire


def test_graph_edge_uses_from_and_to_on_the_wire():
	edge = GraphEdge.parse_raw('{"id":"e1","from":"cli","to":"app","kind":"calls","label":"runs","evidence":[]}')
	assert (edge.source, edge.target) == ("cli", "app")
	assert {"from", "to"} <= json.loads(edge.json()).keys()
	assert {"from", "to"} <= GraphEdge.schema()["properties"].keys()


def test_risk_finding_requires_severity():
	with pytest.raises(ValueError, match="severity"):
		Finding(id="f", type="risk", category="security", title="t", detail="d", evidence=[])


def test_partial_status_matches_missing_audit(flask_en):
	with pytest.raises(ValueError, match="partial"):
		Analysis.parse_obj(flask_en.dict() | {"status": "partial"})


def _fill(pattern: str, budget: int, max_lines: int) -> str:
	lines = []
	while len(lines) < max_lines and json_bytes("\n".join([*lines, pattern])) <= budget:
		lines.append(pattern)
	return "\n".join(lines)


def worst_case_audit_request() -> AuditRequest:
	pattern = '\t"\t\'"\t"' * 4
	per_file = _fill(pattern, MAX_EXCERPT_JSON_BYTES, MAX_EXCERPT_LINES)
	files = min(MAX_EXCERPT_FILES, MAX_EXCERPTS_TOTAL_JSON_BYTES // json_bytes(per_file))
	excerpts = [
		Excerpt(path=f'src/"quoted"/file_{i:02}.py', startLine=1, endLine=per_file.count("\n") + 1, content=per_file, reason="core")
		for i in range(files)
	]
	paths = []
	for i in range(MAX_CITABLE_PATHS):
		candidate = f'src/"q"/{i:03}/' + "\t" * 18 + ".py"
		if json_bytes([*paths, candidate]) > MAX_CITABLE_PATHS_JSON_BYTES:
			break
		paths.append(candidate)
	snapshot = RepoSnapshot(
		repo=RepoMeta(owner="o" * 39, name="r" * 100, fullName="O" * 39 + "/" + "R" * 100, commitSha="f" * 40, defaultBranch="main", description='"\t' * 175, stars=10**6),
		languages={f'"Lang\t{i}"': 10**9 for i in range(40)},
		citablePaths=paths,
		treeSummary=_fill('\t"dir"/ (9999 files)', MAX_TREE_SUMMARY_JSON_BYTES, 10**6),
		excerpts=excerpts,
		coverage=Coverage(totalFiles=10**6, keptFiles=10**6, excerptFiles=files, treeTruncated=True),
		fetchedAt="2026-12-13T10:00:00Z",
		github=GithubUsage(restCalls=3, rateLimitRemaining=4999),
	)
	return AuditRequest(runId="run_" + "x" * 32, snapshot=snapshot, lang="en")


def test_worst_case_audit_request_envelope_fits_the_message_budget():
	message = worst_case_audit_request()
	snapshot = message.snapshot
	assert json_bytes([e.content for e in snapshot.excerpts]) > MAX_EXCERPTS_TOTAL_JSON_BYTES * 0.95
	assert json_bytes(snapshot.citablePaths) > MAX_CITABLE_PATHS_JSON_BYTES * 0.95
	assert json_bytes(snapshot.treeSummary) > MAX_TREE_SUMMARY_JSON_BYTES * 0.95

	sender = Identity.from_seed("envelope-size-test-sender", 0)
	target = Identity.from_seed("envelope-size-test-target", 0).address
	assert envelope_bytes(message, sender, target) <= MAX_AGENT_MESSAGE_BYTES


def test_envelope_payload_is_base64_of_the_model_json(flask_snapshot):
	message = AuditRequest(runId="r1", snapshot=flask_snapshot, lang="en")
	envelope = Envelope(version=1, sender="a", target="b", session="00000000-0000-4000-8000-000000000000", schema_digest="d")
	envelope.encode_payload(message.model_dump_json())
	assert base64.b64decode(envelope.payload).decode() == message.model_dump_json()
	assert len(envelope.payload) == 4 * -(-len(message.model_dump_json().encode()) // 3)
