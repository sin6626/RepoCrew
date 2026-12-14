import asyncio
import time

import httpx
import pytest
import respx

from repocrew.cache import CF_API, KV, analysis_key
from repocrew.coordinator import parse_repo
from repocrew.limits import DAILY_LLM_CALLS
from repocrew.models import FileRef, RepoRef, RunRequest

HEAD_URL = "https://api.github.com/repos/pallets/flask/commits/HEAD"


SHA = "49943b5a94413a530761350f04e896f76e8d620e"
REPO = RepoRef(owner="pallets", name="flask")


async def settle(service):
	await service.drain()


def run(lang="en", **fields):
	return RunRequest(repo="https://github.com/pallets/flask", lang=lang, **fields)


def known(service, sha=SHA):
	"""B1: a caller's sha only selects a commit the Coordinator resolved itself, as request_run and the chat path do."""
	service.cache.put_head(REPO, sha)
	return sha


def head_ok(sha=SHA):
	return httpx.Response(200, json={"sha": sha}, headers={"x-ratelimit-remaining": "4000"})


@respx.mock
async def test_cold_start_then_cache_hit_uses_the_head_cache(world):
	service, specialists = world
	head = respx.get(HEAD_URL).mock(return_value=head_ok())
	first = await service.request_run(run(), "1.1.1.1")
	assert first.runId and not first.analysis
	await settle(service)
	second = await service.request_run(run(), "1.1.1.1")
	assert second.analysis.runId == first.runId
	assert head.call_count == 1
	assert specialists.calls == {"scout": 1, "architect": 1, "auditor": 1}


@respx.mock
async def test_two_concurrent_same_language_requests_share_one_run(world):
	service, specialists = world
	respx.get(HEAD_URL).mock(return_value=head_ok())
	first, second = await asyncio.gather(service.request_run(run(), "1.1.1.1"), service.request_run(run(), "2.2.2.2"))
	assert first.runId == second.runId
	await settle(service)
	assert specialists.calls["scout"] == 1
	replay = service.events(first.runId, -1)
	assert replay.done and [e.seq for e in replay.events] == list(range(len(replay.events)))
	assert (replay.events[0].stage, replay.events[-1].runStatus) == ("run", "done")


@respx.mock
async def test_other_language_waits_for_the_inflight_structure_then_localizes(world, analyses):
	service, specialists = world
	respx.get(HEAD_URL).mock(return_value=head_ok())
	en = await service.request_run(run("en"), "1.1.1.1")
	zh = await service.request_run(run("zh"), "1.1.1.1")
	assert en.runId != zh.runId
	await settle(service)
	assert specialists.calls == {"scout": 1, "architect": 2, "auditor": 2}
	events = service.events(zh.runId, -1).events
	assert ("scout", "skipped") in [(e.stage, e.status) for e in events]
	localized = events[-1].analysis
	original = analyses["en"]
	assert [n.id for n in localized.map.nodes] == [n.id for n in original.map.nodes]
	assert [(e.id, e.source, e.target) for e in localized.map.edges] == [(e.id, e.source, e.target) for e in original.map.edges]
	assert [[f.path for f in n.files] for n in localized.map.nodes] == [[f.path for f in n.files] for n in original.map.nodes]
	assert localized.map == analyses["zh"].map
	cached = await service.request_run(run("zh", sha=SHA), "1.1.1.1")
	assert cached.analysis == localized


async def test_requests_with_a_sha_never_call_github(world):
	service, specialists = world
	with respx.mock(assert_all_called=False) as router:
		github = router.route(host="api.github.com").mock(return_value=httpx.Response(500))
		started = await service.request_run(run(sha=known(service)), "1.1.1.1")
		await settle(service)
		ja = await service.request_run(run("ja", sha=SHA), "1.1.1.1")
		await settle(service)
		cached = await service.request_run(run("ja", sha=SHA), "1.1.1.1")
		assert started.runId and ja.runId and cached.analysis.lang == "ja"
		assert github.call_count == 0


async def test_invalid_sha_and_repo_inputs_are_rejected_without_github(world):
	service, _ = world
	with respx.mock(assert_all_called=False) as router:
		github = router.route(host="api.github.com").mock(return_value=httpx.Response(500))
		for request in (run(sha="abc"), run(sha=SHA.upper()), run(sha=SHA + "0"), RunRequest(repo="https://gitlab.com/a/b", lang="en"), RunRequest(repo="a b", lang="en")) + tuple(
			RunRequest(repo=repo, lang="en") for repo in ("http://localhost/foo", "https://localhost/a/tree/main", "https://intranet/repo", "www.evil/repo")
		):
			assert (await service.request_run(request, "1.1.1.1")).error == "invalid_input"
		assert github.call_count == 0


@pytest.mark.parametrize(
	"text",
	["https://github.com/pallets/flask", "http://github.com/pallets/flask", "https://www.github.com/pallets/flask/", "github.com/pallets/flask.git", "pallets/flask", "https://github.com/pallets/flask/tree/main/src"],
)
def test_repo_input_accepts_every_github_form(text):
	assert parse_repo(text) == REPO


@respx.mock
async def test_force_on_the_same_sha_reruns_but_never_rewrites_the_cache(world):
	service, specialists = world
	head = respx.get(HEAD_URL).mock(return_value=head_ok())
	await service.request_run(run(), "1.1.1.1")
	await settle(service)
	path = service.cache.path(analysis_key(REPO, SHA, "en"))
	before = (path.stat().st_mtime_ns, path.read_bytes())
	forced = await service.request_run(run(force=True), "1.1.1.1")
	await settle(service)
	assert forced.runId and specialists.calls["scout"] == 2
	assert head.call_count == 2
	assert service.events(forced.runId, -1).events[-1].analysis.runId == forced.runId
	assert (path.stat().st_mtime_ns, path.read_bytes()) == before


@respx.mock
async def test_force_in_a_new_language_on_a_known_sha_only_reaches_the_event_log(world):
	service, _ = world
	await service.request_run(run(sha=known(service)), "1.1.1.1")
	await settle(service)
	latest_en = service.cache.get_latest(REPO, "en")
	forced = await service.request_run(run("ko", sha=SHA, force=True), "1.1.1.1")
	await settle(service)
	assert service.events(forced.runId, -1).events[-1].analysis.lang == "ko"
	assert service.cache.get_analysis(REPO, SHA, "ko") is None
	assert service.cache.get_latest(REPO, "ko") is None
	assert service.cache.get_latest(REPO, "en") == latest_en
	new_commit = known(service, f"{9:040x}")
	fresh = await service.request_run(run("ko", sha=new_commit, force=True), "1.1.1.1")
	await settle(service)
	assert service.cache.get_analysis(REPO, new_commit, "ko").runId == fresh.runId


@respx.mock
async def test_inflight_force_runs_never_share_a_flight_and_hit_the_force_window(world):
	service, specialists = world
	specialists.gate = asyncio.Event()
	forced = [await service.request_run(run(sha=known(service), force=True), "1.1.1.1") for _ in range(4)]
	assert len({r.runId for r in forced[:3]}) == 3 and not service.flights
	assert forced[3].error == "client_rate_limited" and forced[3].retryAfterSec > 0
	assert service.limits.active_cold_starts == 3
	normal = await service.request_run(run(sha=SHA), "1.1.1.1")
	assert normal.runId not in {r.runId for r in forced[:3]}
	specialists.gate.set()
	await settle(service)
	assert service.limits.active_cold_starts == 0 and not service.forced


@respx.mock
async def test_each_cached_run_writes_kv_exactly_twice_and_a_same_sha_force_never(world):
	service, _ = world
	respx.get(HEAD_URL).mock(return_value=head_ok())
	writes = respx.put(url__startswith=f"{CF_API}/accounts/acct/storage/kv/namespaces/ns/values/").mock(return_value=httpx.Response(200))
	service.cache.kv = KV("acct", "ns", "kv-token")

	def written():
		return [call.request.url.raw_path.decode().rsplit("/", 1)[1] for call in writes.calls]

	try:
		await service.request_run(run("en"), "1.1.1.1")
		await settle(service)
		assert written() == [f"analysis%3Apallets%2Fflask%40{SHA}%3Aen", "latest%3Apallets%2Fflask%3Aen"]
		await service.request_run(run("zh", sha=SHA), "1.1.1.1")
		await settle(service)
		assert written()[2:] == [f"analysis%3Apallets%2Fflask%40{SHA}%3Azh", "latest%3Apallets%2Fflask%3Azh"]
		for lang in ("en", "ko"):
			await service.request_run(run(lang, sha=SHA, force=True), "1.1.1.1")
		await settle(service)
		assert writes.call_count == 4
	finally:
		await service.cache.kv.aclose()


@respx.mock
async def test_partial_is_completed_by_retrying_only_the_auditor(world, flask_snapshot):
	service, specialists = world
	respx.get(HEAD_URL).mock(return_value=head_ok())
	specialists.hang = {"auditor"}
	await service.request_run(run(), "1.1.1.1")
	await settle(service)
	partial = service.cache.get_analysis(REPO, SHA, "en")
	assert (partial.status, partial.audit) == ("partial", None)
	assert "pyproject.toml" not in {e.path for e in partial.excerpts}

	extra = specialists.audit.findings[0].copy(update={"id": "f7-manifest", "evidence": [FileRef(path="pyproject.toml")]})
	specialists.audit = specialists.audit.copy(update={"findings": [*specialists.audit.findings[:5], extra]})
	specialists.hang = set()
	calls_before = dict(specialists.calls)
	retried = await service.request_run(run(sha=SHA, retry="auditor"), "1.1.1.1")
	await settle(service)
	done = service.cache.get_analysis(REPO, SHA, "en")
	assert (done.status, done.runId) == ("done", retried.runId)
	assert done.audit is not None and done.map == partial.map
	paths = [e.path for e in done.excerpts]
	assert "pyproject.toml" in paths and len(paths) == len(set(paths))
	assert {k: specialists.calls[k] - calls_before.get(k, 0) for k in specialists.calls} == {"scout": 0, "architect": 0, "auditor": 1}
	assert [s.status for s in done.stages] == ["done", "done", "done"]
	assert (await service.request_run(run(sha=SHA, retry="auditor"), "1.1.1.1")).error == "invalid_input"
	assert (await service.request_run(run(retry="auditor"), "1.1.1.1")).error == "invalid_input"


@respx.mock
async def test_rate_limited_github_serves_a_stale_cache(world, clock):
	service, _ = world
	respx.get(HEAD_URL).mock(return_value=head_ok())
	await service.request_run(run(), "1.1.1.1")
	await settle(service)
	clock[0] += 3600
	reset = int(time.time()) + 900
	respx.get(HEAD_URL).mock(return_value=httpx.Response(403, headers={"x-ratelimit-remaining": "0", "x-ratelimit-reset": str(reset)}))
	stale = await service.request_run(run("ko"), "1.1.1.1")
	assert stale.stale is True and stale.analysis.repo.commitSha == SHA


@respx.mock
async def test_rate_limited_github_without_cache_reports_when_to_retry(world):
	service, _ = world
	reset = int(time.time()) + 900
	respx.get(HEAD_URL).mock(return_value=httpx.Response(403, headers={"x-ratelimit-remaining": "0", "x-ratelimit-reset": str(reset)}))
	response = await service.request_run(run(), "1.1.1.1")
	assert response.error == "github_rate_limited" and 890 <= response.retryAfterSec <= 900
	assert response.analysis is None and not response.stale


async def test_sixth_cold_start_from_one_client_is_rate_limited(world):
	service, _ = world
	shas = [f"{i:040x}" for i in range(1, 7)]
	responses = []
	for sha in shas:
		responses.append(await service.request_run(run(sha=known(service, sha)), "9.9.9.9"))
		await settle(service)
	assert all(r.runId for r in responses[:5])
	assert responses[5].error == "client_rate_limited" and responses[5].retryAfterSec > 0
	assert (await service.request_run(run(sha=known(service, f"{7:040x}")), "8.8.8.8")).runId


async def test_fifth_concurrent_cold_start_is_rejected_and_slots_come_back(world):
	service, specialists = world
	specialists.gate = asyncio.Event()
	started = [await service.request_run(run(sha=known(service, f"{i:040x}")), f"10.0.0.{i}") for i in range(1, 5)]
	assert all(r.runId for r in started)
	fifth = await service.request_run(run(sha=known(service, f"{5:040x}")), "10.0.0.5")
	assert fifth.error == "client_rate_limited" and fifth.retryAfterSec > 0
	assert service.limits.active_cold_starts == 4
	specialists.gate.set()
	await settle(service)
	assert service.limits.active_cold_starts == 0


async def test_slots_are_returned_after_timeouts_and_crashes(world):
	service, specialists = world
	specialists.hang = {"scout"}
	timed_out = await service.request_run(run(sha=known(service, f"{1:040x}")), "1.1.1.1")
	await settle(service)
	assert service.events(timed_out.runId, -1).events[-1].error == "agent_timeout"
	specialists.hang, specialists.explode = set(), True
	crashed = await service.request_run(run(sha=known(service, f"{2:040x}")), "1.1.1.1")
	await settle(service)
	assert service.events(crashed.runId, -1).events[-1].runStatus == "failed"
	assert service.limits.active_cold_starts == 0
	assert not service.flights


async def test_daily_llm_budget_stops_new_runs_but_serves_the_cache(world):
	service, _ = world
	await service.request_run(run(sha=known(service)), "1.1.1.1")
	await settle(service)
	service.limits.llm.spend(DAILY_LLM_CALLS - service.limits.llm.spent)
	cold = await service.request_run(run(sha=known(service, f"{1:040x}")), "1.1.1.1")
	localize = await service.request_run(run("ja", sha=SHA), "1.1.1.1")
	cached = await service.request_run(run(sha=SHA), "1.1.1.1")
	assert cold.error == localize.error == "client_rate_limited"
	assert cold.retryAfterSec > 0 and localize.retryAfterSec > 0
	assert cached.analysis is not None


@pytest.mark.parametrize("force", [False, True])
async def test_a_visitor_sha_the_coordinator_does_not_know_moves_nothing(world, force):
	service, specialists = world
	with respx.mock(assert_all_called=False) as router:
		head = router.get(HEAD_URL).mock(return_value=head_ok())
		await service.request_run(run(), "1.1.1.1")
		await settle(service)
		latest = service.cache.get_latest(REPO, "en")
		calls = dict(specialists.calls)
		github = router.route(host="api.github.com").mock(return_value=httpx.Response(500))
		kv = router.put(url__startswith=f"{CF_API}/").mock(return_value=httpx.Response(200))
		service.cache.kv = KV("acct", "ns", "kv-token")
		try:
			for lang in ("en", "zh", "ja", "ko", "en", "zh"):
				refused = await service.request_run(run(lang, sha="deadbeef" * 5, force=force or None), "6.6.6.6")
				assert (refused.error, refused.runId, refused.analysis) == ("invalid_input", None, None)
			await settle(service)
		finally:
			await service.cache.kv.aclose()
		assert specialists.calls == calls
		assert head.call_count == 1 and github.call_count == 0 and kv.call_count == 0
		assert service.cache.get_latest(REPO, "en") == latest and latest.repo.commitSha == SHA
		assert service.cache.get_analysis(REPO, "deadbeef" * 5, "en") is None
		# Refusals spend no quota: the same client still gets a full window of real runs (3 reruns or 5 cold starts).
		for i in range(1, 4 if force else 6):
			assert (await service.request_run(run(sha=known(service, f"{i:040x}"), force=force or None), "6.6.6.6")).runId
			await settle(service)


async def test_known_shas_still_pass_the_guard(world):
	service, _ = world
	with respx.mock(assert_all_called=False) as router:
		github = router.route(host="api.github.com").mock(return_value=httpx.Response(500))
		head = known(service)
		inflight = await service.request_run(run(sha=head), "1.1.1.1")
		service.cache.put_head(REPO, f"{8:040x}")
		attached = await service.request_run(run("zh", sha=SHA), "2.2.2.2")
		assert inflight.runId and attached.runId, "a sha with a structure run in flight is known"
		await settle(service)
		cached = await service.request_run(run("ja", sha=SHA), "3.3.3.3")
		assert cached.runId or cached.analysis, "a sha with a cached structure is known"
		await settle(service)
		assert github.call_count == 0


async def test_unknown_run_has_no_events(world):
	service, _ = world
	assert service.events("run_missing", -1) is None



async def test_a_new_language_on_an_old_shared_commit_leaves_latest_on_head(world):
	"""R3, the Advisor PoC: commit X has English only, HEAD moved to Y (English and Japanese), then X is asked in Japanese."""
	service, _ = world
	old, new = "a" * 40, "b" * 40
	service.cache.put_head(REPO, old)
	await service.request_run(run("en"), "1.1.1.1")
	await settle(service)
	service.cache.put_head(REPO, new)
	for lang in ("en", "ja"):
		await service.request_run(run(lang), "1.1.1.1")
		await settle(service)
	assert service.cache.get_latest(REPO, "ja").repo.commitSha == new
	accepted = await service.request_run(run("ja", sha=old), "1.1.1.1")
	await settle(service)
	assert accepted.runId and service.cache.get_analysis(REPO, old, "ja") is not None
	assert service.cache.get_latest(REPO, "ja").repo.commitSha == new
	assert (await service.request_run(run("ja"), "1.1.1.1")).analysis.repo.commitSha == new
