import argparse
import asyncio
import json
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

from uagents import Agent, Context, Model, Protocol
from uagents_core.contrib.protocols.chat import (
	ChatAcknowledgement,
	ChatMessage,
	TextContent,
	chat_protocol_spec,
)

from repocrew.config import AGENTS_DIR, AgentName, Settings, load_settings, use_certifi_ca_bundle
from repocrew.github import GitHub, GithubError, Usage
from repocrew.lang import NATIVE_NAMES, detect_chat_lang, stage_line, usage_text
from repocrew.models import (
	Analysis,
	ArchitectRequest,
	ArchitectResponse,
	ArchitectureMap,
	AuditReport,
	AuditRequest,
	AuditResponse,
	ErrorCode,
	Excerpt,
	Lang,
	LocalizeRequest,
	LocalizeResponse,
	RepoRef,
	RepoSnapshot,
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

STAGE_TIMEOUT_SEC: dict[StageName, float] = {"scout": 10.0, "architect": 12.0, "auditor": 10.0}
EVENT_RETENTION_SEC = 600.0
AGENT_TITLES = {"scout": "Scout", "architect": "Architect", "auditor": "Auditor"}

Request = Callable[[StageName, Model, type[Model]], Awaitable[Model]]

chat_proto = Protocol(spec=chat_protocol_spec)


def compose_reply(text: str) -> str:
	return usage_text(detect_chat_lang(text))


async def handle_chat(ctx: Context, sender: str, msg: ChatMessage) -> None:
	await ctx.send(
		sender,
		ChatAcknowledgement(timestamp=datetime.now(timezone.utc), acknowledged_msg_id=msg.msg_id),
	)
	text = "\n".join(item.text for item in msg.content if isinstance(item, TextContent)).strip()
	if not text:
		return
	await ctx.send(
		sender,
		ChatMessage(
			timestamp=datetime.now(timezone.utc),
			msg_id=uuid4(),
			content=[TextContent(text=compose_reply(text))],
		),
	)


async def handle_ack(ctx: Context, sender: str, msg: ChatAcknowledgement) -> None:
	ctx.logger.debug(f"ack from {sender} for {msg.acknowledged_msg_id}")


chat_proto.on_message(ChatMessage)(handle_chat)
chat_proto.on_message(ChatAcknowledgement)(handle_ack)


def now_iso() -> str:
	return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


class RunLog:
	def __init__(self, run_id: str, addresses: dict[AgentName, str], clock: Callable[[], float]):
		self.run_id = run_id
		self.addresses = addresses
		self.events: list[StageEvent] = []
		self.finished_at: float | None = None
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
		return event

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

	def _prune(self) -> None:
		now = self.clock()
		expired = [run_id for run_id, log in self.runs.items() if log.done and now - log.finished_at > EVENT_RETENTION_SEC]
		for run_id in expired:
			del self.runs[run_id]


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

	async def cold_start(self, log: RunLog, repo: RepoRef, sha: str, lang: Lang) -> Analysis | None:
		log.emit("run", "started")
		log.emit("scout", "started", line=stage_line("scout_started", lang, repo=f"{repo.owner}/{repo.name}", sha=sha[:7]))
		outcome = await self._call("scout", ScoutRequest(runId=log.run_id, repo=repo, sha=sha, lang=lang), ScoutResponse)
		response = outcome.response
		if response is None or response.error or response.snapshot is None:
			code = "agent_timeout" if response is None else response.error or "github_unavailable"
			self._fail_stage(log, outcome, code, lang)
			self._finish_failed(log, code)
			return None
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
			return None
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
		return analysis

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


def cited_excerpts(snapshot: RepoSnapshot, map_: ArchitectureMap, audit: AuditReport | None) -> list[Excerpt]:
	paths = cited_paths(map_, audit)
	unique: dict[str, Excerpt] = {}
	for excerpt in snapshot.excerpts:
		if excerpt.path in paths:
			unique.setdefault(excerpt.path, excerpt)
	return list(unique.values())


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
	)
	agent.include(chat_proto, publish_manifest=is_prod)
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


async def run_cli(repo_arg: str, lang: Lang, localize_to: Lang | None, out: Path | None) -> int:
	settings = load_settings()
	registry = RunRegistry(agent_addresses(settings))
	orchestrator = Orchestrator(specialist_request(settings))
	owner, _, name = repo_arg.partition("/")
	repo = RepoRef(owner=owner.lower(), name=name.lower())
	github = GitHub(github_token(settings))
	try:
		sha = await github.resolve_head(repo, Usage())
	except GithubError as error:
		print(json.dumps({"error": error.code, "detail": str(error), "retryAfterSec": error.retry_after_sec}))
		return 1
	finally:
		await github.aclose()

	logs = [registry.create()]
	analysis = await orchestrator.cold_start(logs[0], repo, sha, lang)
	if analysis and localize_to:
		logs.append(registry.create())
		await orchestrator.localize(logs[1], analysis, localize_to)
	for log in logs:
		print(f"run {log.run_id}")
		for event in log.events:
			print(describe_event(event))
	if out:
		out.write_text(json.dumps([[json.loads(event.json()) for event in log.events] for log in logs], ensure_ascii=False, indent="\t"))
	return 0 if all(log.events[-1].runStatus != "failed" for log in logs) else 1


def main() -> None:
	parser = argparse.ArgumentParser(description="Run the Coordinator agent, or orchestrate one analysis with --run.")
	parser.add_argument("--run", metavar="OWNER/NAME", help="analyze one repository against the running specialist agents")
	parser.add_argument("--lang", default="en", choices=["en", "zh", "ja", "ko"])
	parser.add_argument("--localize", choices=["en", "zh", "ja", "ko"], help="after the cold start, localize the result into this language")
	parser.add_argument("--out", type=Path, help="write every StageEvent as JSON to this file")
	args = parser.parse_args()
	use_certifi_ca_bundle()
	if args.run:
		raise SystemExit(asyncio.run(run_cli(args.run, args.lang, args.localize, args.out)))
	use_fresh_event_loop()
	build_agent(load_settings()).run()


if __name__ == "__main__":
	main()
