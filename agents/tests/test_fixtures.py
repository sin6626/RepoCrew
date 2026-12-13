import json
import typing
from pathlib import Path

import pytest

from repocrew.models import Analysis, ErrorCode, RepoSnapshot, RunResponse, StageEvent
from repocrew.validate import backfill_node_ids, cited_paths, repair_audit, repair_map

FIXTURES = Path(__file__).resolve().parents[2] / "shared" / "fixtures"
SNAPSHOTS = {
	"flask": RepoSnapshot.parse_file(FIXTURES / "snapshot.flask.json"),
	"escape-string-regexp": RepoSnapshot.parse_file(FIXTURES / "snapshot.escape-string-regexp.json"),
}
ANALYSES = sorted(FIXTURES.glob("analysis.*.json"))
EVENT_FILES = sorted(FIXTURES.glob("events/*.json"))
ERROR_FILES = sorted(FIXTURES.glob("errors/*.json"))


def assert_valid_analysis(analysis: Analysis) -> None:
	snapshot = SNAPSHOTS[analysis.repo.name]
	assert analysis.repo == snapshot.repo == analysis.scout.repo
	repaired_map = repair_map(analysis.map, snapshot, analysis.lang)
	assert (repaired_map.value, repaired_map.notes) == (analysis.map, [])
	if analysis.audit:
		repaired_audit = repair_audit(analysis.audit, snapshot, analysis.lang)
		assert repaired_audit.notes == []
		assert backfill_node_ids(repaired_audit.value, analysis.map) == analysis.audit
	assert {e.path for e in analysis.excerpts} == cited_paths(analysis.map, analysis.audit) & {e.path for e in snapshot.excerpts}
	assert all(e in snapshot.excerpts for e in analysis.excerpts)


@pytest.mark.parametrize("path", ANALYSES, ids=lambda p: p.name)
def test_analysis_fixture_passes_models_and_validation(path):
	assert_valid_analysis(Analysis.parse_file(path))


def test_flask_fixture_has_ten_nodes_and_twenty_four_edges_in_every_language():
	shapes = set()
	for lang in ("en", "zh", "ja", "ko"):
		analysis = Analysis.parse_file(FIXTURES / f"analysis.flask.{lang}.json")
		assert (len(analysis.map.nodes), len(analysis.map.edges), len(analysis.map.tour)) == (10, 24, 5)
		structure = analysis.map.copy(update={
			"headline": "",
			"nodes": [n.copy(update={"label": "", "summary": ""}) for n in analysis.map.nodes],
			"edges": [e.copy(update={"label": ""}) for e in analysis.map.edges],
			"tour": [s.copy(update={"title": "", "narration": ""}) for s in analysis.map.tour],
		})
		shapes.add(structure.json())
	assert len(shapes) == 1


def test_partial_and_small_repo_fixtures():
	partial = Analysis.parse_file(FIXTURES / "analysis.flask.partial.en.json")
	assert (partial.status, partial.audit) == ("partial", None)
	assert [s.status for s in partial.stages] == ["done", "done", "timeout"]
	small = Analysis.parse_file(FIXTURES / "analysis.escape-string-regexp.en.json")
	assert len(small.map.nodes) == 3 and small.scout.coverage.keptFiles < 15


@pytest.mark.parametrize("path", EVENT_FILES + ERROR_FILES, ids=lambda p: p.name)
def test_event_sequences_are_ordered_and_end_in_a_run_event(path):
	data = json.loads(path.read_text())
	events = [StageEvent.parse_obj(e) for e in (data["events"] if isinstance(data, dict) else data)]
	if not events:
		return
	assert [e.seq for e in events] == list(range(len(events)))
	assert len({e.runId for e in events}) == 1
	last = events[-1]
	assert last.stage == "run" and last.runStatus is not None
	if last.analysis:
		assert last.runStatus == last.analysis.status
		assert_valid_analysis(last.analysis)


def test_cold_start_streams_scout_then_architect_and_auditor_in_parallel():
	events = [StageEvent.parse_obj(e) for e in json.loads((FIXTURES / "events/cold-start.en.json").read_text())]
	order = [(e.stage, e.status) for e in events]
	assert order[:5] == [("run", "started"), ("scout", "started"), ("scout", "done"), ("architect", "started"), ("auditor", "started")]
	assert events[3].elapsedMs == events[4].elapsedMs


def test_localize_sequence_skips_scout():
	events = [StageEvent.parse_obj(e) for e in json.loads((FIXTURES / "events/localize.zh.json").read_text())]
	assert ("scout", "skipped") in [(e.stage, e.status) for e in events]
	assert events[-1].analysis.lang == "zh" and events[-1].analysis.baseLang == "en"


def test_every_error_code_has_a_fixture():
	assert {p.stem for p in ERROR_FILES} == set(typing.get_args(ErrorCode))
	for path in ERROR_FILES:
		data = json.loads(path.read_text())
		response = RunResponse.parse_obj(data["response"])
		codes = {response.error} | {e["error"] for e in data["events"]}
		assert path.stem in codes


def test_stale_response_fixture():
	response = RunResponse.parse_file(FIXTURES / "response.stale.en.json")
	assert response.stale is True
	assert_valid_analysis(response.analysis)
