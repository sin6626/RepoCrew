import argparse
import asyncio
import json
import logging
import re
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import datetime, timezone
from functools import partial
from pathlib import Path
from uuid import uuid4

from uagents import Agent, Context, Model

from repocrew.ask import AskService
from repocrew.bridge import Bridge, bridge_secret
from repocrew.cache import Cache, kv_from_env, repo_key
from repocrew.chat import Chat, telemetry_from_env
from repocrew.config import AGENTS_DIR, AgentName, Settings, load_settings, use_certifi_ca_bundle
from repocrew.duel import Side, compute_metrics, validate_verdict
from repocrew.github import DEFAULT_RETRY_AFTER_SEC, GitHub, GithubError, Usage, parse_repo
from repocrew.limits import CONCURRENCY_RETRY_AFTER_SEC, Limits
from repocrew.lang import NATIVE_NAMES, stage_line
from repocrew.models import (
	Analysis,
	ArchitectRequest,
	ArchitectResponse,
	ArchitectureMap,
	AskApiRequest,
	AuditReport,
	AuditRequest,
	AuditResponse,
	DuelApiRequest,
	DuelRequest,
	DuelResponse,
	DuelResult,
	DuelVerdict,
	ErrorCode,
	EventsResponse,
	Excerpt,
	JobResponse,
	Lang,
	LocalizeRequest,
	LocalizeResponse,
	RepoRef,
	RepoSnapshot,
	RunRequest,
	RunResponse,
	ScoutRequest,
	ScoutResponse,
	ScoutSummary,
	StageEvent,
	StageName,
	StageRecord,
)
from repocrew.runtime import NoRegistration, agent_addresses, call_specialist, local_endpoint, specialist_resolver, use_fresh_event_loop
from repocrew.scout import github_token
from repocrew.validate import InvalidOutput, backfill_node_ids, cited_paths, localize, localized_texts, repair_audit, repair_map

# G-A, measured live: Scout 9.7 to 11 s on anonymous GitHub; Architect 11.7 to 16.6 s and Auditor 3.5 to 8.9 s on
# asi1-mini. Architect and Auditor also leave room for the Workers AI fallback (map about 35 s, audit about 20 s).
STAGE_TIMEOUT_SEC: dict[StageName, float] = {"scout": 25.0, "architect": 60.0, "auditor": 30.0}
EVENT_RETENTION_SEC = 600.0
# Every run keeps its events for EVENT_RETENTION_SEC. Past this many, no new run starts, whatever client key a request
# carries (a client can rotate IPv6 addresses); cached results are still served.
MAX_ACTIVE_RUNS = 2000
AGENT_TITLES = {"scout": "Scout", "architect": "Architect", "auditor": "Auditor"}
COLD_START_LLM_CALLS = 2
DUEL_TIMEOUT_SEC = 30.0
# A side that needs a cold start waits for Scout, Architect and Auditor; this only stops a duel that would never end.
DUEL_SIDE_TIMEOUT_SEC = 120.0
DUEL_FOLLOW_SEC = 0.2
DUEL_LLM_CALLS = 1
SHA = re.compile(r"[0-9a-f]{40}")

Request = Callable[[StageName, Model, type[Model]], Awaitable[Model]]
Job = Callable[["RunLog"], Awaitable[Analysis | None]]
LOGGER = logging.getLogger("repocrew.coordinator")



def now_iso() -> str:
	return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


class RunLog:
	def __init__(self, run_id: str, addresses: dict[AgentName, str], clock: Callable[[], float]):
		self.run_id = run_id
		self.addresses = addresses
		self.events: list[StageEvent] = []
		self.finished_at: float | None = None
		self._finished = asyncio.Event()
		self._clock = clock
		self._started = clock()

	@property
	def done(self) -> bool:
		return self.finished_at is not None

	def emit(self, stage: StageName | str, status: str, **fields) -> StageEvent:
		event = StageEvent(
			runId=self.run_id,
			seq=len(self.events),
			stage=stage,
			agentAddress=self.addresses["coordinator" if stage == "run" else stage],
			status=status,
			elapsedMs=int((self._clock() - self._started) * 1000),
			**fields,
		)
		self.events.append(event)
		if stage == "run" and status in ("done", "failed"):
			self.finished_at = self._clock()
			self._finished.set()
		return event

	async def wait(self, timeout: float) -> bool:
		try:
			await asyncio.wait_for(self._finished.wait(), max(timeout, 0))
		except TimeoutError:
			pass
		return self.done

	def after(self, seq: int) -> list[StageEvent]:
		return [event for event in self.events if event.seq > seq]


class RunRegistry:
	def __init__(self, addresses: dict[AgentName, str], clock: Callable[[], float] = time.monotonic):
		self.addresses = addresses
		self.clock = clock
		self.runs: dict[str, RunLog] = {}

	def create(self) -> RunLog:
		self._prune()
		log = RunLog(f"run_{uuid4().hex[:16]}", self.addresses, self.clock)
		self.runs[log.run_id] = log
		return log

	def get(self, run_id: str) -> RunLog | None:
		self._prune()
		return self.runs.get(run_id)

	def full(self) -> bool:
		self._prune()
		return len(self.runs) >= MAX_ACTIVE_RUNS

	def _prune(self) -> None:
		now = self.clock()
		expired = [run_id for run_id, log in self.runs.items() if log.done and now - log.finished_at > EVENT_RETENTION_SEC]
		for run_id in expired:
			del self.runs[run_id]


@dataclass(frozen=True)
class ColdStart:
	analysis: Analysis | None
	snapshot: RepoSnapshot | None


@dataclass(frozen=True)
class StageOutcome:
	stage: StageName
	response: Model | None
	started_at: str
	duration_ms: int


class Orchestrator:
	def __init__(self, request: Request, timeouts: dict[StageName, float] | None = None):
		self.request = request
		self.timeouts = timeouts or STAGE_TIMEOUT_SEC

	async def _call(self, stage: StageName, message: Model, response_type: type[Model]) -> StageOutcome:
		started_at, began = now_iso(), time.monotonic()
		try:
			response = await asyncio.wait_for(self.request(stage, message, response_type), self.timeouts[stage])
		except TimeoutError:
			response = None
		return StageOutcome(stage, response, started_at, int((time.monotonic() - began) * 1000))

	def _fail_stage(self, log: RunLog, outcome: StageOutcome, code: ErrorCode, lang: Lang) -> StageRecord:
		agent = AGENT_TITLES[outcome.stage]
		if outcome.response is None:
			line = stage_line("timeout", lang, agent=agent, seconds=f"{self.timeouts[outcome.stage]:g}")
			log.emit(outcome.stage, "timeout", line=line, error=code)
			status = "timeout"
		else:
			log.emit(outcome.stage, "failed", line=stage_line("failed", lang, agent=agent, error=code), error=code)
			status = "failed"
		return _record(log, outcome, status, error=code)

	def _finish_failed(self, log: RunLog, code: ErrorCode) -> None:
		log.emit("run", "failed", runStatus="failed", error=code)

	async def cold_start(self, log: RunLog, repo: RepoRef, sha: str, lang: Lang) -> ColdStart:
		log.emit("run", "started")
		log.emit("scout", "started", line=stage_line("scout_started", lang, repo=f"{repo.owner}/{repo.name}", sha=sha[:7]))
		outcome = await self._call("scout", ScoutRequest(runId=log.run_id, repo=repo, sha=sha, lang=lang), ScoutResponse)
		response = outcome.response
		if response is None or response.error or response.snapshot is None:
			code = "agent_timeout" if response is None else response.error or "github_unavailable"
			self._fail_stage(log, outcome, code, lang)
			self._finish_failed(log, code)
			return ColdStart(None, None)
		snapshot = response.snapshot
		summary = ScoutSummary(repo=snapshot.repo, languages=snapshot.languages, coverage=snapshot.coverage, fetchedAt=snapshot.fetchedAt)
		log.emit("scout", "done", line=response.lines[0] if response.lines else None, result=summary)
		records = {"scout": _record(log, outcome, "done")}

		log.emit("architect", "started", line=stage_line("architect_started", lang))
		log.emit("auditor", "started", line=stage_line("auditor_started", lang))
		calls = [
			self._call("architect", ArchitectRequest(runId=log.run_id, snapshot=snapshot, lang=lang), ArchitectResponse),
			self._call("auditor", AuditRequest(runId=log.run_id, snapshot=snapshot, lang=lang), AuditResponse),
		]
		map_: ArchitectureMap | None = None
		audit: AuditReport | None = None
		map_error: ErrorCode | None = None
		for finished in asyncio.as_completed(calls):
			outcome = await finished
			if outcome.stage == "architect":
				map_, records["architect"], map_error = self._take_map(log, outcome, snapshot, lang)
			else:
				audit, records["auditor"] = self._take_audit(log, outcome, snapshot, lang)

		if map_ is None:
			self._finish_failed(log, map_error or "agent_timeout")
			return ColdStart(None, snapshot)
		final_audit = backfill_node_ids(audit, map_) if audit else None
		analysis = Analysis(
			runId=log.run_id,
			status="done" if final_audit else "partial",
			repo=snapshot.repo,
			lang=lang,
			baseLang=lang,
			scout=summary,
			map=map_,
			audit=final_audit,
			excerpts=cited_excerpts(snapshot, map_, final_audit),
			stages=[records["scout"], records["architect"], records["auditor"]],
			createdAt=now_iso(),
		)
		log.emit("run", "done", runStatus=analysis.status, analysis=analysis)
		return ColdStart(analysis, snapshot)

	def _take_map(self, log: RunLog, outcome: StageOutcome, snapshot: RepoSnapshot, lang: Lang):
		response = outcome.response
		if response is None or response.error or response.map is None:
			code = "agent_timeout" if response is None else response.error or "llm_invalid_output"
			return None, self._fail_stage(log, outcome, code, lang), code
		try:
			map_ = repair_map(response.map, snapshot, lang).value
		except InvalidOutput:
			return None, self._fail_stage(log, outcome, "llm_invalid_output", lang), "llm_invalid_output"
		line = stage_line("architect_done", lang, headline=map_.headline, nodes=len(map_.nodes), edges=len(map_.edges))
		log.emit("architect", "done", line=line, model=response.model, result=map_)
		return map_, _record(log, outcome, "done", model=response.model, provider=response.provider), None

	def _take_audit(self, log: RunLog, outcome: StageOutcome, snapshot: RepoSnapshot, lang: Lang):
		response = outcome.response
		if response is None or response.error or response.audit is None:
			code = "agent_timeout" if response is None else response.error or "llm_invalid_output"
			return None, self._fail_stage(log, outcome, code, lang)
		try:
			audit = repair_audit(response.audit, snapshot, lang).value
		except InvalidOutput:
			return None, self._fail_stage(log, outcome, "llm_invalid_output", lang)
		highlights = sum(finding.type == "highlight" for finding in audit.findings)
		line = stage_line("auditor_done", lang, headline=audit.headline, highlights=highlights, risks=len(audit.findings) - highlights)
		log.emit("auditor", "done", line=line, model=response.model, result=audit)
		return audit, _record(log, outcome, "done", model=response.model, provider=response.provider)

	async def localize(self, log: RunLog, source: Analysis, lang: Lang) -> Analysis | None:
		if not log.events:
			log.emit("run", "started")
		log.emit("scout", "skipped")
		records = {"scout": StageRecord(stage="scout", agentAddress=log.addresses["scout"], status="skipped", startedAt=now_iso(), durationMs=0)}
		targets: dict[StageName, ArchitectureMap | AuditReport] = {"architect": source.map}
		if source.audit:
			targets["auditor"] = source.audit
		calls = []
		for stage, value in targets.items():
			log.emit(stage, "started", line=stage_line(f"{stage}_localize_started", lang, language=NATIVE_NAMES[lang]))
			message = LocalizeRequest(
				runId=log.run_id,
				target="map" if stage == "architect" else "audit",
				fromLang=source.lang,
				lang=lang,
				texts=localized_texts(value),
			)
			calls.append(self._call(stage, message, LocalizeResponse))

		translated: dict[StageName, ArchitectureMap | AuditReport] = {}
		failure: ErrorCode | None = None
		for finished in asyncio.as_completed(calls):
			outcome = await finished
			response = outcome.response
			code: ErrorCode | None = None
			if response is None or response.error or response.texts is None:
				code = "agent_timeout" if response is None else response.error or "llm_invalid_output"
			else:
				try:
					value = localize(targets[outcome.stage], response.texts, lang)
				except InvalidOutput:
					code = "llm_invalid_output"
			if code:
				failure = failure or code
				records[outcome.stage] = self._fail_stage(log, outcome, code, lang)
				continue
			translated[outcome.stage] = value
			log.emit(outcome.stage, "done", line=_localized_line(outcome.stage, value, lang), model=response.model, result=value)
			records[outcome.stage] = _record(log, outcome, "done", model=response.model, provider=response.provider)

		if failure:
			self._finish_failed(log, failure)
			return None
		analysis = source.copy(
			update={
				"runId": log.run_id,
				"lang": lang,
				"map": translated["architect"],
				"audit": translated.get("auditor"),
				"stages": [records[stage] for stage in ("scout", "architect", "auditor") if stage in records],
				"createdAt": now_iso(),
			}
		)
		log.emit("run", "done", runStatus=analysis.status, analysis=analysis)
		return analysis


	async def retry_auditor(self, log: RunLog, cached: Analysis, snapshot: RepoSnapshot) -> Analysis | None:
		lang = cached.lang
		log.emit("run", "started")
		log.emit("auditor", "started", line=stage_line("auditor_started", lang))
		outcome = await self._call("auditor", AuditRequest(runId=log.run_id, snapshot=snapshot, lang=lang), AuditResponse)
		audit, record = self._take_audit(log, outcome, snapshot, lang)
		if audit is None:
			self._finish_failed(log, record.error or "agent_timeout")
			return None
		final_audit = backfill_node_ids(audit, cached.map)
		analysis = cached.copy(
			update={
				"runId": log.run_id,
				"status": "done",
				"audit": final_audit,
				"excerpts": unique_excerpts([*cached.excerpts, *cited_excerpts(snapshot, cached.map, final_audit)]),
				"stages": [*(stage for stage in cached.stages if stage.stage != "auditor"), record],
				"createdAt": now_iso(),
			}
		)
		log.emit("run", "done", runStatus="done", analysis=analysis)
		return analysis


@dataclass
class Flight:
	log: RunLog
	task: asyncio.Task
	is_structure: bool


class Service:
	def __init__(self, cache: Cache, github: GitHub, orchestrator: Orchestrator, registry: RunRegistry, limits: Limits):
		self.cache = cache
		self.github = github
		self.orchestrator = orchestrator
		self.registry = registry
		self.limits = limits
		self.flights: dict[tuple[str, str, Lang], Flight] = {}
		self.forced: set[asyncio.Task] = set()
		self.asks = AskService(cache, registry, limits, orchestrator.request)
		self.duels = DuelService(self)

	async def drain(self) -> None:
		await asyncio.gather(*self.duels.tasks)
		await asyncio.gather(*(flight.task for flight in list(self.flights.values())), *self.forced, *self.asks.tasks)

	async def request_ask(self, request: AskApiRequest, client: str) -> JobResponse:
		return await self.asks.ask(request, client)

	async def request_duel(self, request: DuelApiRequest, client: str) -> JobResponse:
		return await self.duels.duel(request, client)

	def events(self, run_id: str, after: int) -> EventsResponse | None:
		log = self.registry.get(run_id)
		return None if log is None else EventsResponse(events=log.after(after), done=log.done)

	async def request_run(self, request: RunRequest, client: str) -> RunResponse:
		repo = parse_repo(request.repo)
		if repo is None or (request.sha is not None and not SHA.fullmatch(request.sha)):
			return RunResponse(error="invalid_input")
		if request.sha is not None and not self._knows(repo, request.sha):
			# PRD 5.4 and D5: a caller's sha only selects a commit this Coordinator already knows. An unknown one (an old
			# commit, or a fork's commit, which GitHub serves under the upstream path) would otherwise move `latest:`.
			return RunResponse(error="invalid_input")
		if request.retry == "auditor":
			return self._retry_auditor(repo, request.sha, request.lang) if request.sha else RunResponse(error="invalid_input")
		sha = request.sha or (None if request.force else self.cache.get_head(repo))
		if sha is None:
			try:
				sha = await self.github.resolve_head(repo, Usage())
			except GithubError as error:
				return self._github_failure(repo, request.lang, error)
			self.cache.put_head(repo, sha)
		return self._serve(repo, sha, request.lang, client, bool(request.force))

	def _github_failure(self, repo: RepoRef, lang: Lang, error: GithubError) -> RunResponse:
		if error.code in ("github_rate_limited", "github_unavailable") and (stale := self.cache.get_any_latest(repo, lang)):
			return RunResponse(analysis=stale, stale=True)
		if error.code == "github_rate_limited":
			return RunResponse(error=error.code, retryAfterSec=error.retry_after_sec or DEFAULT_RETRY_AFTER_SEC)
		return RunResponse(error=error.code)

	def _serve(self, repo: RepoRef, sha: str, lang: Lang, client: str, force: bool) -> RunResponse:
		key = (repo_key(repo), sha)
		if force:
			return self._force(repo, sha, lang, client, key)
		if cached := self.cache.get_analysis(repo, sha, lang):
			return RunResponse(analysis=cached)
		if flight := self.flights.get((*key, lang)):
			return RunResponse(runId=flight.log.run_id)
		if self.registry.full():
			return RunResponse(error="client_rate_limited", retryAfterSec=CONCURRENCY_RETRY_AFTER_SEC)
		base = self._base(repo, sha)
		pending = self._structure_flight(key)
		if base or pending:
			if retry_after := self.limits.admit_llm_work(COLD_START_LLM_CALLS):
				return RunResponse(error="client_rate_limited", retryAfterSec=retry_after)
			return self._launch(key, lang, lambda log: self._localize(log, lang, base, pending), is_structure=False)
		if retry_after := self.limits.admit_cold_start(client, False, COLD_START_LLM_CALLS):
			return RunResponse(error="client_rate_limited", retryAfterSec=retry_after)
		return self._launch(key, lang, lambda log: self._cold_start(log, repo, sha, lang, write_cache=True), is_structure=True)

	def _force(self, repo: RepoRef, sha: str, lang: Lang, client: str, key: tuple[str, str]) -> RunResponse:
		# PRD 5.8: forcing a commit we already have (or are already building) reruns for the event log only; only a new commit may enter the cache.
		if self.registry.full():
			return RunResponse(error="client_rate_limited", retryAfterSec=CONCURRENCY_RETRY_AFTER_SEC)
		if retry_after := self.limits.admit_cold_start(client, True, COLD_START_LLM_CALLS):
			return RunResponse(error="client_rate_limited", retryAfterSec=retry_after)
		same_sha = self.cache.get_structure(repo, sha) is not None or self._structure_flight(key) is not None
		log = self.registry.create()
		task = asyncio.get_running_loop().create_task(self._guarded(log, lambda log: self._cold_start(log, repo, sha, lang, write_cache=not same_sha)))
		self.forced.add(task)
		task.add_done_callback(self.forced.discard)
		return RunResponse(runId=log.run_id)

	def _knows(self, repo: RepoRef, sha: str) -> bool:
		"""Cached structure, a structure run in flight, or the HEAD this Coordinator resolved itself (chat deep links)."""
		key = (repo_key(repo), sha)
		return self.cache.get_structure(repo, sha) is not None or self._structure_flight(key) is not None or self.cache.get_head(repo) == sha

	def _structure_flight(self, key: tuple[str, str]) -> Flight | None:
		return next((flight for (name, commit, _), flight in self.flights.items() if (name, commit) == key and flight.is_structure), None)

	def _base(self, repo: RepoRef, sha: str) -> Analysis | None:
		base_lang = self.cache.get_structure(repo, sha)
		return self.cache.get_analysis(repo, sha, base_lang) if base_lang else None

	def _retry_auditor(self, repo: RepoRef, sha: str, lang: Lang) -> RunResponse:
		key = (repo_key(repo), sha)
		if flight := self.flights.get((*key, lang)):
			return RunResponse(runId=flight.log.run_id)
		cached = self.cache.get_analysis(repo, sha, lang)
		snapshot = self.cache.get_snapshot(repo, sha)
		if cached is None or cached.status != "partial" or snapshot is None:
			return RunResponse(error="invalid_input")
		if self.registry.full():
			return RunResponse(error="client_rate_limited", retryAfterSec=CONCURRENCY_RETRY_AFTER_SEC)
		if retry_after := self.limits.admit_llm_work(1):
			return RunResponse(error="client_rate_limited", retryAfterSec=retry_after)
		return self._launch(key, lang, lambda log: self._fill_audit(log, cached, snapshot), is_structure=False)

	def _launch(self, key: tuple[str, str], lang: Lang, job: Job, is_structure: bool) -> RunResponse:
		log = self.registry.create()
		flight_key = (*key, lang)

		async def run_and_forget() -> Analysis | None:
			try:
				return await self._guarded(log, job)
			finally:
				self.flights.pop(flight_key, None)

		self.flights[flight_key] = Flight(log, asyncio.get_running_loop().create_task(run_and_forget()), is_structure)
		return RunResponse(runId=log.run_id)

	async def _guarded(self, log: RunLog, job: Job) -> Analysis | None:
		try:
			return await job(log)
		except Exception:
			LOGGER.exception("run %s crashed", log.run_id)
			if not log.done:
				log.emit("run", "failed", runStatus="failed", error="agent_timeout")
			return None

	async def _cold_start(self, log: RunLog, repo: RepoRef, sha: str, lang: Lang, write_cache: bool) -> Analysis | None:
		try:
			result = await self.orchestrator.cold_start(log, repo, sha, lang)
		finally:
			self.limits.release_cold_start()
		if result.analysis and write_cache:
			self.cache.put_snapshot(result.snapshot)
			await self.cache.put_analysis(result.analysis)
		return result.analysis

	async def _localize(self, log: RunLog, lang: Lang, base: Analysis | None, pending: Flight | None) -> Analysis | None:
		if base is None:
			log.emit("run", "started")
			base = await pending.task
			if base is None:
				log.emit("run", "failed", runStatus="failed", error=pending.log.events[-1].error or "agent_timeout")
				return None
		analysis = await self.orchestrator.localize(log, base, lang)
		if analysis:
			await self.cache.put_analysis(analysis)
		return analysis

	async def _fill_audit(self, log: RunLog, cached: Analysis, snapshot: RepoSnapshot) -> Analysis | None:
		analysis = await self.orchestrator.retry_auditor(log, cached, snapshot)
		if analysis:
			await self.cache.put_analysis(analysis, fills_audit=True)
		return analysis


class SideFailed(Exception):
	def __init__(self, code: ErrorCode):
		super().__init__(code)
		self.code = code


class DuelService:
	"""`POST /bridge/duel` (PRD V3-01). Each repository goes through `request_run`, so the same caches, single-flight
	runs, `localize` and cold-start limits apply as for one analysis. Then one `DuelRequest` goes to Auditor and its
	verdict is checked again here. Without a verdict the duel still ends `partial`, with both analyses and the metrics."""

	def __init__(self, service: Service, timeout: float = DUEL_TIMEOUT_SEC, side_timeout: float = DUEL_SIDE_TIMEOUT_SEC):
		self.service = service
		self.timeout = timeout
		self.side_timeout = side_timeout
		self.tasks: set[asyncio.Task] = set()
		self.flights: dict[tuple[str, str, Lang], str] = {}

	async def duel(self, request: DuelApiRequest, client: str) -> JobResponse:
		first, second = parse_repo(request.a), parse_repo(request.b)
		if first is None or second is None or repo_key(first) == repo_key(second):
			return JobResponse(error="invalid_input")
		key = (repo_key(first), repo_key(second), request.lang)
		if run_id := self.flights.get(key):
			return JobResponse(runId=run_id)
		# B-V3-1: a duel of two cached repositories with a cached verdict needs no limit on its own, yet keeps a RunLog
		# with both analyses for EVENT_RETENTION_SEC. So every new duel request is admitted, before any work is done.
		if self.service.registry.full():
			return JobResponse(error="client_rate_limited", retryAfterSec=CONCURRENCY_RETRY_AFTER_SEC)
		if retry_after := self.service.limits.admit_duel_request(client):
			return JobResponse(error="client_rate_limited", retryAfterSec=retry_after)
		repos = (first, second)
		sides = await asyncio.gather(*(self.service.request_run(RunRequest(repo=f"{repo.owner}/{repo.name}", lang=request.lang), client) for repo in repos))
		if refused := next((side for side in sides if side.analysis is None and side.runId is None), None):
			return JobResponse(error=refused.error or "backend_unavailable", retryAfterSec=refused.retryAfterSec)
		if run_id := self.flights.get(key):
			return JobResponse(runId=run_id)
		log = self.service.registry.create()
		self.flights[key] = log.run_id
		task = asyncio.get_running_loop().create_task(self._run(log, key, repos, sides, request.lang, client))
		self.tasks.add(task)
		task.add_done_callback(self.tasks.discard)
		return JobResponse(runId=log.run_id)

	async def _run(self, log: RunLog, key: tuple[str, str, Lang], repos: tuple[RepoRef, RepoRef], sides: list[RunResponse], lang: Lang, client: str) -> None:
		try:
			log.emit("run", "started")
			first, second = await self._both_sides(log, repos, sides, lang)
			verdict, record, retry_after = await self._verdict(log, first, second, lang, client)
			result = DuelResult(
				runId=log.run_id,
				status="done" if verdict else "partial",
				lang=lang,
				repoA=first,
				repoB=second,
				metricsA=compute_metrics(first.map),
				metricsB=compute_metrics(second.map),
				verdict=verdict,
				stage=record,
				retryAfterSec=retry_after,
				createdAt=now_iso(),
			)
			log.emit("run", "done", runStatus=result.status, duel=result)
		except SideFailed as failure:
			log.emit("run", "failed", runStatus="failed", error=failure.code)
		except Exception:
			LOGGER.exception("duel %s crashed", log.run_id)
			if not log.done:
				log.emit("run", "failed", runStatus="failed", error="agent_timeout")
		finally:
			self.flights.pop(key, None)

	async def _both_sides(self, log: RunLog, repos: tuple[RepoRef, RepoRef], sides: list[RunResponse], lang: Lang) -> list[Analysis]:
		"""Both analyses, or the first side's failure at once: the other side's run goes on and fills the cache anyway."""
		tasks = [asyncio.create_task(self._side(log, repo, side, lang)) for repo, side in zip(repos, sides)]
		done, pending = await asyncio.wait(tasks, timeout=self.side_timeout, return_when=asyncio.FIRST_EXCEPTION)
		failure = next((task.exception() for task in tasks if task in done and task.exception()), None)
		for task in pending:
			task.cancel()
		if failure:
			raise failure
		if pending:
			raise SideFailed("agent_timeout")
		return [task.result() for task in tasks]

	async def _side(self, log: RunLog, repo: RepoRef, response: RunResponse, lang: Lang) -> Analysis:
		if response.analysis:
			analysis = response.analysis
			nodes, edges = len(analysis.map.nodes), len(analysis.map.edges)
			log.emit("scout", "skipped", line=stage_line("duel_side_cached", lang, repo=analysis.repo.fullName, nodes=nodes, edges=edges))
			return analysis
		side = self.service.registry.get(response.runId)
		if side is None:
			raise SideFailed("agent_timeout")
		name, seen = f"{repo.owner}/{repo.name}", -1
		while True:
			finished = await side.wait(DUEL_FOLLOW_SEC)
			for event in side.after(seen):
				seen = event.seq
				if event.stage != "run":
					# Each repository's agents speak in the duel's log too, named, without their payloads.
					log.emit(event.stage, event.status, line=f"`{name}` · {event.line}" if event.line else None, model=event.model, error=event.error)
			if finished:
				break
		last = side.events[-1]
		if last.status == "done" and last.analysis:
			return last.analysis
		raise SideFailed(last.error or "agent_timeout")

	async def _verdict(self, log: RunLog, first: Analysis, second: Analysis, lang: Lang, client: str) -> tuple[DuelVerdict | None, StageRecord, int | None]:
		"""The verdict and Auditor's record, plus the seconds to wait when a limit refused the LLM call."""
		names = {"a": first.repo.fullName, "b": second.repo.fullName}
		if cached := self.service.cache.get_duel(first.repo, second.repo, lang):
			verdict, record = cached
			log.emit("auditor", "skipped", line=_duel_line(verdict, names, lang), model=record.model)
			return verdict, record, None
		record = partial(StageRecord, stage="auditor", agentAddress=log.addresses["auditor"], startedAt=now_iso())
		limits = self.service.limits
		if retry_after := limits.admit_duel(client, DUEL_LLM_CALLS):
			log.emit("auditor", "failed", line=stage_line("failed", lang, agent="Auditor", error="client_rate_limited"), error="client_rate_limited")
			return None, record(status="failed", durationMs=0, error="client_rate_limited"), retry_after
		began = time.monotonic()
		# Nothing between the admission above and this `try` may raise, or the concurrency slot would never come back.
		try:
			log.emit("auditor", "started", line=stage_line("duel_started", lang, **names))
			message = DuelRequest(runId=log.run_id, mapA=first.map, auditA=first.audit, mapB=second.map, auditB=second.audit, lang=lang)
			response = await asyncio.wait_for(self.service.orchestrator.request("auditor", message, DuelResponse), self.timeout)
		except TimeoutError:
			response = None
		finally:
			limits.release_duel()
		duration = int((time.monotonic() - began) * 1000)
		model, provider = (response.model, response.provider) if response else (None, None)
		code: ErrorCode | None = None
		if response is None:
			code = "agent_timeout"
		elif response.error or response.verdict is None:
			code = response.error or "llm_invalid_output"
		else:
			# Auditor checked its verdict; the Coordinator checks it again, against each analysis and its excerpts.
			try:
				verdict = validate_verdict(response.verdict, Side(first.map, first.audit, first.excerpts), Side(second.map, second.audit, second.excerpts), lang)
			except InvalidOutput:
				code = "llm_invalid_output"
		if code:
			status = "timeout" if response is None else "failed"
			line = stage_line("timeout", lang, agent="Auditor", seconds=f"{self.timeout:g}") if response is None else stage_line("failed", lang, agent="Auditor", error=code)
			log.emit("auditor", status, line=line, error=code, model=model)
			return None, record(status=status, durationMs=duration, model=model, provider=provider, error=code), None
		done = record(status="done", durationMs=duration, model=model, provider=provider)
		log.emit("auditor", "done", line=_duel_line(verdict, names, lang), model=model)
		self.service.cache.put_duel(first.repo, second.repo, lang, verdict, done)
		return verdict, done, None


def _duel_line(verdict: DuelVerdict, names: dict[str, str], lang: Lang) -> str:
	return stage_line("duel_done", lang, summary=verdict.summary, evidence_a=len(verdict.evidenceA), evidence_b=len(verdict.evidenceB), **names)


def _record(log: RunLog, outcome: StageOutcome, status: str, **fields) -> StageRecord:
	return StageRecord(
		stage=outcome.stage,
		agentAddress=log.addresses[outcome.stage],
		status=status,
		startedAt=outcome.started_at,
		durationMs=outcome.duration_ms,
		**fields,
	)


def _localized_line(stage: StageName, value: ArchitectureMap | AuditReport, lang: Lang) -> str:
	if isinstance(value, ArchitectureMap):
		return stage_line("architect_localize_done", lang, nodes=len(value.nodes), edges=len(value.edges))
	return stage_line("auditor_localize_done", lang, findings=len(value.findings))


def unique_excerpts(excerpts: list[Excerpt]) -> list[Excerpt]:
	unique: dict[str, Excerpt] = {}
	for excerpt in excerpts:
		unique.setdefault(excerpt.path, excerpt)
	return list(unique.values())


def cited_excerpts(snapshot: RepoSnapshot, map_: ArchitectureMap, audit: AuditReport | None) -> list[Excerpt]:
	paths = cited_paths(map_, audit)
	return unique_excerpts([excerpt for excerpt in snapshot.excerpts if excerpt.path in paths])


def specialist_request(settings: Settings) -> Request:
	addresses = agent_addresses(settings)
	resolver = specialist_resolver(settings)

	async def request(stage: StageName, message: Model, response_type: type[Model]) -> Model:
		return await call_specialist(addresses[stage], message, response_type, resolver)

	return request


def build_agent(settings: Settings) -> Agent:
	port = settings.ports["coordinator"]
	is_prod = settings.profile == "prod"
	agent = Agent(
		name="repocrew",
		seed=settings.seed("coordinator"),
		port=port,
		mailbox=settings.mailbox,
		endpoint=None if settings.mailbox else [local_endpoint(settings, "coordinator")],
		registration_policy=None if is_prod else NoRegistration(),
		readme_path=str(AGENTS_DIR / "AGENTVERSE_README.md") if is_prod else None,
		publish_agent_details=is_prod,
		enable_agent_inspector=is_prod,
		report_events=is_prod,
		handle_messages_concurrently=True,
		mark_inactive_on_shutdown=is_prod,
	)
	github = GitHub(github_token(settings))
	cache = Cache(settings.cache_dir, kv=kv_from_env(settings.profile))
	service = Service(cache, github, Orchestrator(specialist_request(settings)), RunRegistry(agent_addresses(settings)), Limits())
	agent.include(Chat(service, telemetry_from_env()).protocol(), publish_manifest=is_prod)
	bridge = Bridge(service, bridge_secret(), settings.bridge_port)
	# uAgents awaits an Almanac status update (1 s timeout, up to 10 retries) before any on_event("startup") handler,
	# and the bridge sat dark behind it for tens of seconds. It starts the moment the agent's loop runs instead.
	opened = asyncio.get_event_loop().create_task(bridge.start())

	@agent.on_event("shutdown")
	async def close_bridge(ctx: Context) -> None:
		await opened
		await bridge.stop()
		await github.aclose()
		if cache.kv:
			await cache.kv.aclose()

	return agent


def describe_event(event: StageEvent) -> str:
	parts = [f"{event.seq:>2}", f"{event.elapsedMs:>6} ms", f"{event.stage:<9}", f"{event.status:<8}"]
	if event.error:
		parts.append(f"error={event.error}")
	if event.runStatus:
		parts.append(f"runStatus={event.runStatus}")
	if event.model:
		parts.append(f"model={event.model}")
	if event.line:
		parts.append(event.line)
	return "  ".join(parts)


async def run_cli(repo_arg: str, lang: Lang, localize_to: Lang | None, force: bool, out: Path | None) -> int:
	settings = load_settings()
	github = GitHub(github_token(settings))
	service = Service(Cache(settings.cache_dir), github, Orchestrator(specialist_request(settings)), RunRegistry(agent_addresses(settings)), Limits())
	responses = []
	try:
		for request in [RunRequest(repo=repo_arg, lang=lang, force=force or None), *([RunRequest(repo=repo_arg, lang=localize_to)] if localize_to else [])]:
			response = await service.request_run(request, client="cli")
			if response.runId:
				await service.drain()
				log = service.registry.get(response.runId)
				print(f"run {log.run_id}")
				for event in log.events:
					print(describe_event(event))
				responses.append([json.loads(event.json()) for event in log.events])
			else:
				summary = {"error": response.error, "retryAfterSec": response.retryAfterSec, "stale": response.stale}
				if response.analysis:
					summary |= {"cached": response.analysis.runId, "lang": response.analysis.lang, "status": response.analysis.status}
				print(json.dumps(summary))
				responses.append(json.loads(response.json()))
	finally:
		await github.aclose()
	if out:
		out.write_text(json.dumps(responses, ensure_ascii=False, indent="\t"))
	return 0


def main() -> None:
	parser = argparse.ArgumentParser(description="Run the Coordinator agent, or orchestrate one analysis with --run.")
	parser.add_argument("--run", metavar="OWNER/NAME", help="analyze one repository against the running specialist agents")
	parser.add_argument("--lang", default="en", choices=["en", "zh", "ja", "ko"])
	parser.add_argument("--localize", choices=["en", "zh", "ja", "ko"], help="then request the same repository in this language")
	parser.add_argument("--force", action="store_true", help="bypass the head, snapshot, and analysis caches")
	parser.add_argument("--out", type=Path, help="write every StageEvent as JSON to this file")
	args = parser.parse_args()
	use_certifi_ca_bundle()
	if args.run:
		raise SystemExit(asyncio.run(run_cli(args.run, args.lang, args.localize, args.force, args.out)))
	use_fresh_event_loop()
	try:
		agent = build_agent(load_settings())
	except (RuntimeError, OSError) as error:
		raise SystemExit(f"coordinator refuses to start: {error}") from None
	agent.run()


if __name__ == "__main__":
	main()
