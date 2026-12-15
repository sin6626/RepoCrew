import json
from dataclasses import replace

from uagents import Agent, Context, Protocol

from repocrew import prompts
from repocrew.ask import AskDesk
from repocrew.cache import Cache
from repocrew.config import Settings, load_settings, use_certifi_ca_bundle
from repocrew.llm import LLM, Completion, LLMError, endpoints_from_env, item_bounds, strict_json_schema, texts_schema
from repocrew.models import (
	ArchitectRequest,
	AskChunk,
	AskRequest,
	ArchitectResponse,
	ArchitectureMap,
	Lang,
	LocalizeRequest,
	LocalizeResponse,
	RepoSnapshot,
)
from repocrew.runtime import specialist_agent, use_fresh_event_loop
from repocrew.validate import InvalidOutput, aligned_texts, is_tiny, localized_texts, repair_map, with_texts

MAP_SCHEMA = item_bounds(strict_json_schema(ArchitectureMap), nodes=(3, 10), edges=(2, 24), tour=(5, 5))
# A repository with 1 or 2 source files may map to a single module with no connection; the tour keeps its 5 steps.
TINY_MAP_SCHEMA = item_bounds(strict_json_schema(ArchitectureMap), nodes=(1, 10), edges=(0, 24), tour=(5, 5))
# G-A: ASI:One's strict mode pretty-prints JSON, so a real map ran to 10 to 13.5k characters and 2500 tokens cut it off.
MAP_MAX_TOKENS = 8000
LOCALIZE_MAX_TOKENS = 6000


async def generate_map(llm: LLM, snapshot: RepoSnapshot, lang: Lang) -> Completion[ArchitectureMap]:
	def parse(text: str) -> ArchitectureMap:
		return repair_map(ArchitectureMap.parse_raw(text), snapshot, lang).value

	schema = TINY_MAP_SCHEMA if is_tiny(snapshot) else MAP_SCHEMA
	return await llm.complete(prompts.architect_messages(snapshot, lang), "ArchitectureMap", schema, MAP_MAX_TOKENS, parse)


async def translate_texts(llm: LLM, texts: dict[str, str], from_lang: Lang, lang: Lang) -> Completion[dict[str, str]]:
	return await llm.complete(
		prompts.localize_messages(texts, from_lang, lang),
		"LocalizedTexts",
		texts_schema(len(texts)),
		LOCALIZE_MAX_TOKENS,
		lambda text: aligned_texts(texts, parse_texts(text), lang),
	)


async def localize_map(llm: LLM, source: ArchitectureMap, from_lang: Lang, lang: Lang) -> Completion[ArchitectureMap]:
	completion = await translate_texts(llm, localized_texts(source), from_lang, lang)
	return replace(completion, value=with_texts(source, completion.value))


def parse_texts(text: str) -> list[tuple[str, str]]:
	entries = json.loads(text)
	entries = entries.get("texts") if isinstance(entries, dict) else None
	if not isinstance(entries, list) or not all(isinstance(e, dict) and isinstance(e.get("id"), str) and isinstance(e.get("text"), str) for e in entries):
		raise InvalidOutput("localized output is not a list of id and text pairs", retryable=True)
	return [(entry["id"], entry["text"]) for entry in entries]


async def answer_map(llm: LLM, request: ArchitectRequest) -> ArchitectResponse:
	try:
		completion = await generate_map(llm, request.snapshot, request.lang)
	except LLMError as error:
		return ArchitectResponse(runId=request.runId, error=error.code, model=error.model, provider=error.provider)
	return ArchitectResponse(runId=request.runId, map=completion.value, model=completion.model, provider=completion.provider)


async def answer_localize(llm: LLM, request: LocalizeRequest) -> LocalizeResponse:
	try:
		completion = await translate_texts(llm, request.texts, request.fromLang, request.lang)
	except LLMError as error:
		return LocalizeResponse(runId=request.runId, error=error.code, model=error.model, provider=error.provider)
	return LocalizeResponse(runId=request.runId, texts=completion.value, model=completion.model, provider=completion.provider)


def build_agent(settings: Settings) -> Agent:
	llm = LLM(*endpoints_from_env())
	desk = AskDesk("architect", Cache(settings.cache_dir), llm)
	agent = specialist_agent("architect", settings)
	protocol = Protocol(name="repocrew-architect", version="1.0.0")

	@protocol.on_message(AskRequest, replies=AskChunk)
	async def handle_ask(ctx: Context, sender: str, request: AskRequest) -> None:
		await ctx.send(sender, await desk.handle(request))

	@protocol.on_message(ArchitectRequest, replies=ArchitectResponse)
	async def handle_map(ctx: Context, sender: str, request: ArchitectRequest) -> None:
		await ctx.send(sender, await answer_map(llm, request))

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
