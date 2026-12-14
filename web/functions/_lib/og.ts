// PRD V2-02: Open Graph text for a shared tour, in the link's language. Pure, so it is unit-tested.
import { type KvRead, readJson } from "./kv";

export type OgLang = "en" | "zh" | "ja" | "ko";
const LANGS: readonly OgLang[] = ["en", "zh", "ja", "ko"];

const COPY: Record<OgLang, { title: string; fallback: string }> = {
	en: { title: "RepoCrew system map", fallback: "Three Fetch.ai agents map this repository: an interactive system map, a 5-step tour and a code review." },
	zh: { title: "RepoCrew 系统漫游图", fallback: "三位 Fetch.ai 专家为这个仓库画出可交互的系统漫游图、5 步导览和代码评审。" },
	ja: { title: "RepoCrew システムマップ", fallback: "3 体の Fetch.ai エージェントが、このリポジトリのシステムマップ、5 ステップのツアー、コードレビューを作ります。" },
	ko: { title: "RepoCrew 시스템 맵", fallback: "세 명의 Fetch.ai 에이전트가 이 저장소의 인터랙티브 시스템 맵, 5단계 투어, 코드 리뷰를 만듭니다." },
};

/** PRD 7.1 prefixes: zh-TW and zh-HK read as zh, and likewise ja-*, ko-*, en-*. */
function matchLang(tag: string | null | undefined): OgLang | undefined {
	const primary = tag?.trim().toLowerCase().split(/[-_]/)[0];
	return LANGS.find((lang) => lang === primary);
}

/** The supported language the visitor weights highest: `q` defaults to 1, `q=0` and unreadable weights drop out, ties keep header order. */
function acceptedLang(header: string | null): OgLang | undefined {
	const entries = (header ?? "").split(",").map((entry) => {
		const [tag, ...params] = entry.split(";");
		const q = params.find((param) => /^\s*q\s*=/i.test(param))?.split("=")[1];
		return { lang: matchLang(tag), q: q === undefined ? 1 : Number(q) };
	});
	return entries.filter((entry) => entry.lang && entry.q > 0).sort((a, b) => b.q - a.q)[0]?.lang;
}

/** PRD 7.1, server side: a supported `?lang=`, then `Accept-Language`, then en (the same order the SPA follows). */
export function ogLang(param: string | null, acceptLanguage: string | null): OgLang {
	return matchLang(param) ?? acceptedLang(acceptLanguage) ?? "en";
}

/** Only a full HTML page is rewritten: a 304, a 404 or anything that is not HTML goes out as it came. */
export function rewritable(status: number, contentType: string | null): boolean {
	return status === 200 && (contentType?.includes("text/html") ?? false);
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

/**
 * KV only: this commit's analysis when the link names one, then `latest:` in `lang`, then `latest:` in English.
 * `undefined` when KV itself fails (an outage, or the free tier's daily read limit): the page then goes out untouched.
 */
export async function findAnalysis(read: KvRead, owner: string, repo: string, lang: OgLang, sha: string | null): Promise<OgAnalysis | null | undefined> {
	const name = `${owner.toLowerCase()}/${repo.toLowerCase()}`;
	const latest = async (code: OgLang) => readJson<OgAnalysis>(read, await read(`latest:${name}:${code}`));
	try {
		return (sha ? await readJson<OgAnalysis>(read, `analysis:${name}@${sha}:${lang}`) : null) ?? (await latest(lang)) ?? (lang === "en" ? null : await latest("en"));
	} catch {
		return undefined;
	}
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
