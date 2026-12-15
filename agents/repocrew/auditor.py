from dataclasses import replace

from uagents import Agent, Context, Protocol

from repocrew import prompts
from repocrew.architect import answer_localize, translate_texts
from repocrew.ask import AskDesk
from repocrew.cache import Cache
from repocrew.config import Settings, load_settings, use_certifi_ca_bundle
from repocrew.duel import Side, compute_metrics, validate_verdict
from repocrew.llm import Completion, LLM, LLMError, endpoints_from_env, item_bounds, strict_json_schema
from repocrew.models import (
	AskChunk,
	AskRequest,
	AuditReport,
	AuditRequest,
	AuditResponse,
	DuelRequest,
	DuelResponse,
	DuelVerdict,
	Lang,
	LocalizeRequest,
	LocalizeResponse,
	RepoSnapshot,
)
from repocrew.runtime import specialist_agent, use_fresh_event_loop
from repocrew.validate import localized_texts, repair_audit, with_texts

AUDIT_SCHEMA = item_bounds(strict_json_schema(AuditReport, exclude={"Finding": {"nodeIds"}}), findings=(3, 6))
AUDIT_MAX_TOKENS = 3000
DUEL_SCHEMA = item_bounds(strict_json_schema(DuelVerdict), evidenceA=(1, 3), evidenceB=(1, 3))
DUEL_MAX_TOKENS = 700


async def generate_audit(llm: LLM, snapshot: RepoSnapshot, lang: Lang) -> Completion[AuditReport]:
	def parse(text: str) -> AuditReport:
		return repair_audit(AuditReport.parse_raw(text), snapshot, lang).value

	return await llm.complete(prompts.auditor_messages(snapshot, lang), "AuditReport", AUDIT_SCHEMA, AUDIT_MAX_TOKENS, parse)


async def localize_audit(llm: LLM, source: AuditReport, from_lang: Lang, lang: Lang) -> Completion[AuditReport]:
	completion = await translate_texts(llm, localized_texts(source), from_lang, lang)
	return replace(completion, value=with_texts(source, completion.value))


async def answer_audit(llm: LLM, request: AuditRequest) -> AuditResponse:
	try:
		completion = await generate_audit(llm, request.snapshot, request.lang)
	except LLMError as error:
		return AuditResponse(runId=request.runId, error=error.code, model=error.model, provider=error.provider)
	return AuditResponse(runId=request.runId, audit=completion.value, model=completion.model, provider=completion.provider)


async def generate_verdict(llm: LLM, request: DuelRequest) -> Completion[DuelVerdict]:
	sides = Side(request.mapA, request.auditA), Side(request.mapB, request.auditB)

	def parse(text: str) -> DuelVerdict:
		return validate_verdict(DuelVerdict.parse_raw(text), *sides, request.lang)

	messages = prompts.duel_messages(request, compute_metrics(request.mapA), compute_metrics(request.mapB))
	return await llm.complete(messages, "DuelVerdict", DUEL_SCHEMA, DUEL_MAX_TOKENS, parse)


async def answer_duel(llm: LLM, request: DuelRequest) -> DuelResponse:
	try:
		completion = await generate_verdict(llm, request)
	except LLMError as error:
		return DuelResponse(runId=request.runId, error=error.code, model=error.model, provider=error.provider)
	return DuelResponse(runId=request.runId, verdict=completion.value, model=completion.model, provider=completion.provider)


def build_agent(settings: Settings) -> Agent:
	llm = LLM(*endpoints_from_env())
	desk = AskDesk("auditor", Cache(settings.cache_dir), llm)
	agent = specialist_agent("auditor", settings)
	protocol = Protocol(name="repocrew-auditor", version="1.0.0")

	@protocol.on_message(AskRequest, replies=AskChunk)
	async def handle_ask(ctx: Context, sender: str, request: AskRequest) -> None:
		await ctx.send(sender, await desk.handle(request))

	@protocol.on_message(AuditRequest, replies=AuditResponse)
	async def handle_audit(ctx: Context, sender: str, request: AuditRequest) -> None:
		await ctx.send(sender, await answer_audit(llm, request))

	@protocol.on_message(DuelRequest, replies=DuelResponse)
	async def handle_duel(ctx: Context, sender: str, request: DuelRequest) -> None:
		await ctx.send(sender, await answer_duel(llm, request))

	@protocol.on_message(LocalizeRequest, replies=LocalizeResponse)
	async def handle_localize(ctx: Context, sender: str, request: LocalizeRequest) -> None:
		await ctx.send(sender, await answer_localize(llm, request))

	@agent.on_event("shutdown")
	async def close(ctx: Context) -> None:
		await llm.aclose()

	agent.include(protocol)
	return agent


if __name__ == "__main__":
	use_certifi_ca_bundle()
	use_fresh_event_loop()
	build_agent(load_settings()).run()
