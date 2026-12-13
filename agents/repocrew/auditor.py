from repocrew import prompts
from repocrew.architect import parse_texts
from repocrew.llm import LLM, Completion, strict_json_schema, texts_schema
from repocrew.models import AuditReport, Lang, RepoSnapshot
from repocrew.validate import localize, localized_texts, repair_audit

AUDIT_SCHEMA = strict_json_schema(AuditReport, exclude={"Finding": {"nodeIds"}})
AUDIT_MAX_TOKENS = 1500
LOCALIZE_MAX_TOKENS = 1500


async def generate_audit(llm: LLM, snapshot: RepoSnapshot, lang: Lang) -> Completion[AuditReport]:
	def parse(text: str) -> AuditReport:
		return repair_audit(AuditReport.parse_raw(text), snapshot, lang).value

	return await llm.complete(prompts.auditor_messages(snapshot, lang), "AuditReport", AUDIT_SCHEMA, AUDIT_MAX_TOKENS, parse)


async def localize_audit(llm: LLM, source: AuditReport, from_lang: Lang, lang: Lang) -> Completion[AuditReport]:
	texts = localized_texts(source)
	return await llm.complete(
		prompts.localize_messages(texts, from_lang, lang),
		"LocalizedTexts",
		texts_schema(texts),
		LOCALIZE_MAX_TOKENS,
		lambda text: localize(source, parse_texts(text), lang),
	)
