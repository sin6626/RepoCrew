// The Pages Functions' pure helpers (web/functions/_lib), tested here because vitest only runs under web/src.
import { describe, expect, it } from "vitest";
import { BADGE_MAX_BYTES, badgeText, escapeXml, renderBadge } from "../../functions/_lib/badge";
import { escapeAttribute, ogLang, ogTags, ogText } from "../../functions/_lib/og";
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
		expect([ogLang("zh-TW"), ogLang("JA"), ogLang("ko_KR"), ogLang("fr"), ogLang(null)]).toEqual(["zh", "ja", "ko", "en", "en"]);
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
