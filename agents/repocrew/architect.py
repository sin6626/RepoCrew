import json

from repocrew import prompts
from repocrew.llm import LLM, Completion, strict_json_schema, texts_schema
from repocrew.models import ArchitectureMap, Lang, RepoSnapshot
from repocrew.validate import InvalidOutput, localize, localized_texts, repair_map

MAP_SCHEMA = strict_json_schema(ArchitectureMap)
MAP_MAX_TOKENS = 2500
LOCALIZE_MAX_TOKENS = 3000


async def generate_map(llm: LLM, snapshot: RepoSnapshot, lang: Lang) -> Completion[ArchitectureMap]:
	def parse(text: str) -> ArchitectureMap:
		return repair_map(ArchitectureMap.parse_raw(text), snapshot, lang).value

	return await llm.complete(prompts.architect_messages(snapshot, lang), "ArchitectureMap", MAP_SCHEMA, MAP_MAX_TOKENS, parse)


async def localize_map(llm: LLM, source: ArchitectureMap, from_lang: Lang, lang: Lang) -> Completion[ArchitectureMap]:
	texts = localized_texts(source)
	return await llm.complete(
		prompts.localize_messages(texts, from_lang, lang),
		"LocalizedTexts",
		texts_schema(texts),
		LOCALIZE_MAX_TOKENS,
		lambda text: localize(source, parse_texts(text), lang),
	)


def parse_texts(text: str) -> dict[str, str]:
	texts = json.loads(text)
	if not isinstance(texts, dict) or not all(isinstance(value, str) for value in texts.values()):
		raise InvalidOutput("localized output is not a flat object of strings", retryable=True)
	return texts
