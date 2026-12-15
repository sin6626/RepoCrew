// The Pages Functions' pure helpers (web/functions/_lib), tested here because vitest only runs under web/src.
import { describe, expect, it } from "vitest";
import { BADGE_MAX_BYTES, badgeText, escapeXml, findCounts, renderBadge } from "../../functions/_lib/badge";
import type { KvRead } from "../../functions/_lib/kv";
import { escapeAttribute, findAnalysis, ogLang, ogTags, ogText, rewritable } from "../../functions/_lib/og";
import { acceptsBody } from "../../functions/_lib/request";
import staticHeaders from "../../public/_headers?raw";
import { LANGS } from "./i18n";
import { flask } from "./testFixtures";

describe("README badge (PRD V2-03)", () => {
	it("shows the module and finding counts, or explore without an analysis", () => {
		expect(badgeText({ modules: 10, findings: 6 })).toBe("10 modules · 6 findings");
		expect(badgeText({ modules: 1, findings: 1 })).toBe("1 module · 1 finding");
		expect(badgeText(null)).toBe("explore");
		const svg = renderBadge({ modules: 10, findings: 6 });
		expect(svg).toContain(">RepoCrew<");
		expect(svg).toContain(">10 modules · 6 findings<");
		expect(renderBadge(null)).toContain(">explore<");
	});

	it("stays under 5 KB and is well-formed, escaped SVG", () => {
		for (const counts of [null, { modules: 10, findings: 6 }, { modules: 99999, findings: 99999 }]) {
			const svg = renderBadge(counts);
			expect(new TextEncoder().encode(svg).length).toBeLessThanOrEqual(BADGE_MAX_BYTES);
			expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
			expect(svg).not.toMatch(/<script|on\w+=/i);
		}
		expect(escapeXml(`<script>alert("x")</script> & 'y'`)).toBe("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &apos;y&apos;");
	});
});

describe("tour Open Graph text (PRD V2-02)", () => {
	it("follows the link's language and uses that language's headline", () => {
		const titles = new Set<string>();
		for (const lang of LANGS) {
			const analysis = flask(lang);
			const text = ogText(analysis, "pallets", "flask", lang);
			expect(text.description).toBe(analysis.map.headline);
			expect(text.title.startsWith(`${analysis.repo.fullName} · RepoCrew`)).toBe(true);
			titles.add(text.title);
		}
		expect(titles.size).toBe(4);
		expect([ogLang("zh-TW", null), ogLang("JA", null), ogLang("ko_KR", null), ogLang("fr", null), ogLang(null, null)]).toEqual(["zh", "ja", "ko", "en", "en"]);
	});

	it("reads Accept-Language when the link has no lang (PRD 7.1, BUG-V2-04)", () => {
		expect(ogLang(null, "zh-CN,zh;q=0.9,en;q=0.8")).toBe("zh");
		expect(ogLang(null, "zh-HK")).toBe("zh");
		expect(ogLang(null, "ja,en;q=0.5")).toBe("ja");
		expect(ogLang(null, "ko-KR,ko;q=0.9")).toBe("ko");
		// Weight beats order, an unsupported first choice is skipped, q=0 means "not this one", ties keep header order.
		expect(ogLang(null, "fr-FR,ja;q=0.7,ko;q=0.9")).toBe("ko");
		expect(ogLang(null, "ja-JP;q=0.8, ko-KR")).toBe("ko");
		expect(ogLang(null, "zh;q=0,ja;q=0.5")).toBe("ja");
		expect(ogLang(null, "zh;q=0.000,en;q=0.1")).toBe("en");
		expect(ogLang(null, "ja, ko")).toBe("ja");
		expect(ogLang(null, "ja ; Q = 0.5 , KO ; q = 0.9")).toBe("ko");
	});

	it("lets an explicit lang win and falls back to en on headers it cannot use", () => {
		expect(ogLang("ja", "zh-CN,zh;q=0.9")).toBe("ja");
		expect(ogLang("en", "ko-KR")).toBe("en");
		// The SPA's order: a lang it does not support counts as absent, so the browser's language decides.
		expect(ogLang("fr", "ko-KR")).toBe("ko");
		for (const header of [null, "", "*", ";;;,q=abc", "zh;q=abc", "ja;q=", "fr-FR,de;q=0.9", "zh;q=0", ",,,", "x".repeat(4096)]) {
			expect(ogLang(null, header)).toBe("en");
		}
	});

	it("rewrites only a full HTML page", () => {
		expect(rewritable(200, "text/html; charset=utf-8")).toBe(true);
		for (const status of [304, 404, 500, 206]) expect(rewritable(status, "text/html; charset=utf-8")).toBe(false);
		for (const type of ["application/json", "image/svg+xml", null]) expect(rewritable(200, type)).toBe(false);
	});

	it("falls back to localized copy and lists each tag once", () => {
		const text = ogText(null, "pallets", "flask", "ko");
		expect(text.title).toBe("pallets/flask · RepoCrew 시스템 맵");
		expect(text.description).toContain("Fetch.ai");
		const tags = ogTags(text);
		expect(tags.map((tag) => tag.key)).toEqual(["og:title", "og:description", "description", "twitter:title", "twitter:description"]);
		expect(new Set(tags.map((tag) => tag.key)).size).toBe(tags.length);
	});

	it("escapes everything an analysis could smuggle into an attribute", () => {
		expect(escapeAttribute(`"><script>x</script>' & <`)).toBe("&quot;&gt;&lt;script&gt;x&lt;/script&gt;&#39; &amp; &lt;");
	});
});

/** A KV namespace as a plain map; `fail` makes every read reject like an outage or an exhausted daily read limit. */
function kv(values: Record<string, unknown>, fail = false): KvRead & { keys: string[] } {
	const keys: string[] = [];
	const read = async (key: string) => {
		keys.push(key);
		if (fail) throw new Error("KV GET failed: 429 Too Many Requests");
		const value = values[key];
		return value === undefined ? null : typeof value === "string" ? value : JSON.stringify(value);
	};
	return Object.assign(read, { keys });
}

const SHA = "49943b5a94413a530761350f04e896f76e8d620e";

describe("KV reads in the edge functions (Advisor R4)", () => {
	it("finds the shared commit, then latest in the language, then latest in English", async () => {
		const [en, ja] = [flask("en"), flask("ja")];
		const store = { [`analysis:pallets/flask@${SHA}:ja`]: ja, "latest:pallets/flask:en": "analysis:en", "analysis:en": en };
		expect(await findAnalysis(kv(store), "Pallets", "Flask", "ja", SHA)).toEqual(ja);
		const fallback = kv(store);
		expect(await findAnalysis(fallback, "pallets", "flask", "ko", null)).toEqual(en);
		expect(fallback.keys).toEqual(["latest:pallets/flask:ko", "latest:pallets/flask:en", "analysis:en"]);
		expect(await findAnalysis(kv({}), "nobody", "nothing", "en", null)).toBeNull();
	});

	it("tells a KV failure apart from a miss, so the tour page goes out untouched instead of a 500", async () => {
		expect(await findAnalysis(kv({}, true), "pallets", "flask", "en", SHA)).toBeUndefined();
		expect(await findAnalysis(kv({ "latest:pallets/flask:en": "analysis:en", "analysis:en": "{not json" }), "pallets", "flask", "en", null)).toBeUndefined();
	});

	it("counts modules and findings from the first language that has an analysis, and reads explore when KV fails", async () => {
		const zh = flask("zh");
		expect(await findCounts(kv({ "latest:pallets/flask:zh": "analysis:zh", "analysis:zh": zh }), "Pallets", "Flask")).toEqual({ modules: 10, findings: 6 });
		expect(await findCounts(kv({}), "pallets", "flask")).toBeNull();
		expect(await findCounts(kv({}, true), "pallets", "flask")).toBeNull();
		expect(renderBadge(await findCounts(kv({}, true), "pallets", "flask"))).toContain(">explore<");
	});
});

describe("bridge POST bodies (Advisor R5)", () => {
	it("forwards only POSTs declared as JSON, so a cross-site simple request never reaches the Coordinator", () => {
		for (const type of ["application/json", "Application/JSON; charset=utf-8", " application/json ;charset=UTF-8"]) expect(acceptsBody("POST", type)).toBe(true);
		for (const type of [null, "", "text/plain", "text/plain;charset=UTF-8", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x", "application/jsonp", "application/json-patch+json"]) {
			expect(acceptsBody("POST", type)).toBe(false);
		}
		expect(acceptsBody("GET", null)).toBe(true);
	});
});

describe("static headers (web/public/_headers)", () => {
	it("lets only this site and the Merry Shipmas preview frame the pages", () => {
		const rules = staticHeaders.split("\n").map((line) => line.trim());
		expect(rules[0]).toBe("/*");
		expect(rules).toContain("Content-Security-Policy: frame-ancestors 'self' https://app.merryshipmas.com");
		expect(staticHeaders).not.toMatch(/X-Frame-Options/i);
		expect(rules).toContain("X-Content-Type-Options: nosniff");
		expect(rules).toContain("Referrer-Policy: strict-origin-when-cross-origin");
	});
});
