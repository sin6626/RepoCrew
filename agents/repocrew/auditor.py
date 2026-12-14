from dataclasses import replace

from uagents import Agent, Context, Protocol

from repocrew import prompts
from repocrew.architect import answer_localize, translate_texts
from repocrew.ask import AskDesk
from repocrew.cache import Cache
from repocrew.config import Settings, load_settings, use_certifi_ca_bundle
from repocrew.llm import LLM, Completion, LLMError, endpoints_from_env, strict_json_schema
from repocrew.models import AskChunk, AskRequest, AuditReport, AuditRequest, AuditResponse, Lang, LocalizeRequest, LocalizeResponse, RepoSnapshot
from repocrew.runtime import specialist_agent, use_fresh_event_loop
from repocrew.validate import localized_texts, repair_audit, with_texts

AUDIT_SCHEMA = strict_json_schema(AuditReport, exclude={"Finding": {"nodeIds"}})
AUDIT_MAX_TOKENS = 1500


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
