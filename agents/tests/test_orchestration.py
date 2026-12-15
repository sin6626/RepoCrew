import asyncio
import socket
import time

import pytest
from aiohttp import web
from uagents.resolver import RulesBasedResolver
from uagents_core.identity import Identity

from repocrew.coordinator import EVENT_RETENTION_SEC, Orchestrator, RunRegistry, cited_excerpts
from repocrew.models import (
	ArchitectResponse,
	AuditResponse,
	LocalizeResponse,
	RepoRef,
	ScoutRequest,
	ScoutResponse,
)
from repocrew.config import load_settings
from repocrew.runtime import NoRegistration, call_specialist, specialist_agent, use_fresh_event_loop
from repocrew.validate import localized_texts, repair_audit, repair_map

ADDRESSES = {name: f"agent1q{name}" for name in ("coordinator", "scout", "architect", "auditor")}
REPO = RepoRef(owner="pallets", name="flask")
FAST = {"scout": 0.3, "architect": 0.4, "auditor": 0.3}


async def hang():
	await asyncio.Event().wait()


def fake_request(snapshot, analysis, *, hang_on=(), delay=0.0, map_override=None, localized=None, errors=None):
	errors = errors or {}

	async def request(stage, message, response_type):
		if stage in hang_on:
			await hang()
		await asyncio.sleep(delay)
		if response_type is ScoutResponse:
			return ScoutResponse(runId=message.runId, snapshot=snapshot, lines=["Read pallets/flask."])
		if response_type is LocalizeResponse:
			texts = (localized or {}).get(message.target, {})
			return LocalizeResponse(runId=message.runId, texts=texts, model="asi1-mini", provider="asi-one")
		if stage in errors:
			return response_type(runId=message.runId, error=errors[stage], model="asi1-mini", provider="fallback")
		if response_type is ArchitectResponse:
			return ArchitectResponse(runId=message.runId, map=map_override or analysis.map, model="asi1-mini", provider="asi-one")
		audit = analysis.audit.copy(update={"findings": [f.copy(update={"nodeIds": []}) for f in analysis.audit.findings]})
		return AuditResponse(runId=message.runId, audit=audit, model="asi1-mini", provider="fallback")

	return request


def stages(log):
	return [(e.stage, e.status) for e in log.events]


async def test_cold_start_runs_scout_then_architect_and_auditor_in_parallel(flask_snapshot, flask_en):
	registry = RunRegistry(ADDRESSES)
	log = registry.create()
	orchestrator = Orchestrator(fake_request(flask_snapshot, flask_en, delay=0.2), FAST)
	began = time.monotonic()
	analysis = (await orchestrator.cold_start(log, REPO, flask_snapshot.repo.commitSha, "en")).analysis
	elapsed = time.monotonic() - began

	assert stages(log)[:5] == [("run", "started"), ("scout", "started"), ("scout", "done"), ("architect", "started"), ("auditor", "started")]
	assert {stages(log)[5], stages(log)[6]} == {("architect", "done"), ("auditor", "done")}
	assert stages(log)[7] == ("run", "done")
	assert [e.seq for e in log.events] == list(range(len(log.events)))
	assert abs(log.events[3].elapsedMs - log.events[4].elapsedMs) <= 5
	assert elapsed < 0.2 * 3, "architect and auditor must overlap"
	assert {e.agentAddress for e in log.events if e.stage == "run"} == {ADDRESSES["coordinator"]}
	assert log.events[2].result.repo == flask_snapshot.repo

	final = log.events[-1]
	assert (final.runStatus, final.analysis) == ("done", analysis)
	assert analysis.audit == flask_en.audit
	assert repair_map(analysis.map, flask_snapshot, "en").notes == []
	assert repair_audit(analysis.audit, flask_snapshot, "en").notes == []
	paths = [e.path for e in analysis.excerpts]
	assert len(paths) == len(set(paths)) == 13
	assert [(r.stage, r.status, r.provider) for r in analysis.stages] == [("scout", "done", None), ("architect", "done", "asi-one"), ("auditor", "done", "fallback")]
	assert log.done


async def test_hanging_scout_times_out_and_fails_the_run(flask_snapshot, flask_en):
	log = RunRegistry(ADDRESSES).create()
	began = time.monotonic()
	analysis = (await Orchestrator(fake_request(flask_snapshot, flask_en, hang_on={"scout"}), FAST).cold_start(log, REPO, "a" * 40, "ja")).analysis
	assert analysis is None
	assert 0.25 < time.monotonic() - began < 0.6
	assert stages(log) == [("run", "started"), ("scout", "started"), ("scout", "timeout"), ("run", "failed")]
	assert log.events[2].error == log.events[3].error == "agent_timeout"
	assert log.events[3].runStatus == "failed"
	assert "Scout" in log.events[2].line and "0.3" in log.events[2].line


async def test_hanging_auditor_gives_a_partial_run_with_a_valid_map(flask_snapshot, flask_en):
	log = RunRegistry(ADDRESSES).create()
	analysis = (await Orchestrator(fake_request(flask_snapshot, flask_en, hang_on={"auditor"}), FAST).cold_start(log, REPO, "a" * 40, "en")).analysis
	assert (analysis.status, analysis.audit) == ("partial", None)
	assert analysis.map == flask_en.map
	assert ("auditor", "timeout") in stages(log)
	assert (log.events[-1].runStatus, log.events[-1].analysis.status) == ("partial", "partial")
	assert [r.status for r in analysis.stages] == ["done", "done", "timeout"]


async def test_architect_error_fails_the_run_with_its_code(flask_snapshot, flask_en):
	log = RunRegistry(ADDRESSES).create()
	request = fake_request(flask_snapshot, flask_en, errors={"architect": "llm_unavailable"})
	assert (await Orchestrator(request, FAST).cold_start(log, REPO, "a" * 40, "en")).analysis is None
	assert ("architect", "failed") in stages(log)
	assert (log.events[-1].stage, log.events[-1].runStatus, log.events[-1].error) == ("run", "failed", "llm_unavailable")


async def test_coordinator_revalidates_before_accepting_a_map(flask_snapshot, flask_en):
	tiny = flask_en.map.copy(update={"nodes": flask_en.map.nodes[:2]})
	log = RunRegistry(ADDRESSES).create()
	assert (await Orchestrator(fake_request(flask_snapshot, flask_en, map_override=tiny), FAST).cold_start(log, REPO, "a" * 40, "en")).analysis is None
	assert log.events[-1].error == "llm_invalid_output"


async def test_localize_skips_scout_and_keeps_the_structure(flask_snapshot, flask_en, flask_analysis):
	zh = flask_analysis("zh")
	localized = {"map": localized_texts(zh.map), "audit": localized_texts(zh.audit)}
	log = RunRegistry(ADDRESSES).create()
	analysis = await Orchestrator(fake_request(flask_snapshot, flask_en, localized=localized), FAST).localize(log, flask_en, "zh")
	assert ("scout", "skipped") in stages(log)
	assert (analysis.map, analysis.audit) == (zh.map, zh.audit)
	assert (analysis.lang, analysis.baseLang, analysis.status) == ("zh", "en", "done")
	assert analysis.runId == log.run_id != flask_en.runId
	assert analysis.stages[0].status == "skipped"
	assert log.events[-1].runStatus == "done"


async def test_localize_keeps_the_source_text_of_a_missing_key(flask_snapshot, flask_en, flask_analysis):
	zh = flask_analysis("zh")
	broken = localized_texts(zh.map)
	broken.pop("headline")
	log = RunRegistry(ADDRESSES).create()
	request = fake_request(flask_snapshot, flask_en, localized={"map": broken, "audit": localized_texts(zh.audit)})
	analysis = await Orchestrator(request, FAST).localize(log, flask_en, "zh")
	assert analysis.map == zh.map.copy(update={"headline": flask_en.map.headline})
	assert analysis.audit == zh.audit


async def test_localize_with_nothing_translated_fails(flask_snapshot, flask_en, flask_analysis):
	log = RunRegistry(ADDRESSES).create()
	request = fake_request(flask_snapshot, flask_en, localized={"map": localized_texts(flask_en.map), "audit": localized_texts(flask_analysis("zh").audit)})
	assert await Orchestrator(request, FAST).localize(log, flask_en, "zh") is None
	assert (log.events[-1].runStatus, log.events[-1].error) == ("failed", "llm_invalid_output")


def test_event_log_is_kept_ten_minutes_after_the_run_ends():
	now = [0.0]
	registry = RunRegistry(ADDRESSES, clock=lambda: now[0])
	finished, running = registry.create(), registry.create()
	finished.emit("run", "started")
	finished.emit("run", "done", runStatus="done")
	running.emit("run", "started")
	assert [e.seq for e in finished.after(-1)] == [0, 1] and finished.after(0)[0].seq == 1
	now[0] = EVENT_RETENTION_SEC - 1
	assert registry.get(finished.run_id) is finished
	now[0] = EVENT_RETENTION_SEC + 1
	assert registry.get(finished.run_id) is None
	assert registry.get(running.run_id) is running


def test_cited_excerpts_keep_one_excerpt_per_path(flask_snapshot, flask_en):
	doubled = flask_snapshot.copy(update={"excerpts": flask_snapshot.excerpts + flask_snapshot.excerpts})
	paths = [e.path for e in cited_excerpts(doubled, flask_en.map, flask_en.audit)]
	assert len(paths) == len(set(paths))


def free_port() -> int:
	with socket.socket() as sock:
		sock.bind(("127.0.0.1", 0))
		return sock.getsockname()[1]


async def test_wait_for_bounds_a_specialist_that_never_answers():
	async def never_answers(request):
		await hang()

	app = web.Application()
	app.router.add_post("/submit", never_answers)
	runner = web.AppRunner(app, shutdown_timeout=0.1)
	await runner.setup()
	port = free_port()
	await web.TCPSite(runner, "127.0.0.1", port).start()
	address = Identity.generate().address
	resolver = RulesBasedResolver({address: f"http://127.0.0.1:{port}/submit"})
	message = ScoutRequest(runId="r", repo=REPO, sha="a" * 40, lang="en")
	try:
		began = time.monotonic()
		with pytest.raises(TimeoutError):
			await asyncio.wait_for(call_specialist(address, message, ScoutResponse, resolver), 0.5)
		assert time.monotonic() - began < 1.0
	finally:
		await runner.cleanup()


async def test_unreachable_specialist_is_retried_until_the_deadline():
	address = Identity.generate().address
	resolver = RulesBasedResolver({address: f"http://127.0.0.1:{free_port()}/submit"})
	message = ScoutRequest(runId="r", repo=REPO, sha="a" * 40, lang="en")
	began = time.monotonic()
	with pytest.raises(TimeoutError):
		await asyncio.wait_for(call_specialist(address, message, ScoutResponse, resolver), 1.2)
	assert 1.1 < time.monotonic() - began < 1.6


def test_specialists_never_use_a_mailbox_or_remote_registration(tmp_path, monkeypatch):
	env = tmp_path / "dev.env"
	env.write_text("".join(f"{name.upper()}_SEED=test-{name}\n" for name in ADDRESSES))
	monkeypatch.setenv("REPOCREW_ENV_FILE", str(env))
	use_fresh_event_loop()
	agent = specialist_agent("auditor", load_settings("prod"))
	assert isinstance(agent._registration_policy, NoRegistration)
	assert [e.url for e in agent._endpoints] == ["http://127.0.0.1:8003/submit"]
	assert agent._use_mailbox is False
