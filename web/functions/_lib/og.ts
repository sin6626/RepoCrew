// PRD V2-02: Open Graph text for a shared tour, in the link's language. Pure, so it is unit-tested.

export type OgLang = "en" | "zh" | "ja" | "ko";
const LANGS: readonly OgLang[] = ["en", "zh", "ja", "ko"];

const COPY: Record<OgLang, { title: string; fallback: string }> = {
	en: { title: "RepoCrew system map", fallback: "Three Fetch.ai agents map this repository: an interactive system map, a 5-step tour and a code review." },
	zh: { title: "RepoCrew 系统漫游图", fallback: "三位 Fetch.ai 专家为这个仓库画出可交互的系统漫游图、5 步导览和代码评审。" },
	ja: { title: "RepoCrew システムマップ", fallback: "3 体の Fetch.ai エージェントが、このリポジトリのシステムマップ、5 ステップのツアー、コードレビューを作ります。" },
	ko: { title: "RepoCrew 시스템 맵", fallback: "세 명의 Fetch.ai 에이전트가 이 저장소의 인터랙티브 시스템 맵, 5단계 투어, 코드 리뷰를 만듭니다." },
};

/** PRD 7.1 prefixes: zh-TW and zh-HK read as zh; anything else unknown reads as en. */
export function ogLang(value: string | null): OgLang {
	const primary = value?.trim().toLowerCase().split(/[-_]/)[0];
	return LANGS.find((lang) => lang === primary) ?? "en";
}

export function escapeAttribute(text: string): string {
	return text.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}

export interface OgAnalysis {
	repo: { fullName: string };
	map: { headline: string };
}

export interface OgText {
	title: string;
	description: string;
}

export function ogText(analysis: OgAnalysis | null, owner: string, repo: string, lang: OgLang): OgText {
	const copy = COPY[lang];
	if (analysis) return { title: `${analysis.repo.fullName} · ${copy.title}`, description: analysis.map.headline };
	return { title: `${owner}/${repo} · ${copy.title}`, description: copy.fallback };
}

/** The tags the tour page carries; `property` for Open Graph, `name` for the rest. */
export function ogTags(text: OgText): { attribute: "property" | "name"; key: string; content: string }[] {
	return [
		{ attribute: "property", key: "og:title", content: text.title },
		{ attribute: "property", key: "og:description", content: text.description },
		{ attribute: "name", key: "description", content: text.description },
		{ attribute: "name", key: "twitter:title", content: text.title },
		{ attribute: "name", key: "twitter:description", content: text.description },
	];
}
