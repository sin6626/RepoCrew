import { describe, expect, it } from "vitest";
import { LANGS, t } from "./i18n";
import { SUMMARY_MAX_CHARS, badgeMarkdown, clip, shareUrl, summaryMarkdown } from "./share";
import { flask } from "./testFixtures";

const SHA = "49943b5a94413a530761350f04e896f76e8d620e";
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

describe("share links (PRD V2-02, V2-03)", () => {
	it("pins lang and sha, encodes path segments and accepts the local origin", () => {
		expect(shareUrl({ owner: "pallets", name: "flask" }, "zh", SHA)).toBe(`https://repocrew.sin6626.me/tour/pallets/flask?lang=zh&sha=${SHA}`);
		expect(shareUrl({ owner: "a b", name: "c#d" }, "en", SHA, "http://127.0.0.1:8789/")).toBe(`http://127.0.0.1:8789/tour/a%20b/c%23d?lang=en&sha=${SHA}`);
	});

	it("writes the badge Markdown exactly as the PRD gives it", () => {
		expect(badgeMarkdown({ owner: "sin6626", name: "RepoCrew" })).toBe(
			"[![Explore with RepoCrew](https://repocrew.sin6626.me/badge/sin6626/RepoCrew.svg)](https://repocrew.sin6626.me/tour/sin6626/RepoCrew)",
		);
	});
});

describe("summaryMarkdown (PRD V2-04)", () => {
	it.each(LANGS)("carries every required part in %s", (lang) => {
		const analysis = flask(lang);
		const summary = summaryMarkdown(analysis, lang);
		expect(summary.length).toBeLessThanOrEqual(SUMMARY_MAX_CHARS);
		expect(summary).toContain(`${analysis.repo.fullName}@${SHA.slice(0, 7)}`);
		expect(summary).toContain(analysis.map.headline);
		for (const node of analysis.map.nodes) expect(summary).toContain(`- ${node.label} · \`${node.files[0].path}\``);
		for (const finding of analysis.audit!.findings.slice(0, 3)) expect(summary).toContain(`${finding.title} · \`${finding.evidence[0].path}\``);
		expect(summary).not.toContain(analysis.audit!.findings[3].title);
		for (const key of ["share.summaryTitle", "share.modules", "share.findings"] as const) expect(summary).toContain(t(key, {}, lang));
		expect(summary.endsWith(`[${t("share.openTour", {}, lang)}](${shareUrl(analysis.repo, lang, SHA)})`)).toBe(true);
	});

	it("stays within 2000 characters on absurd input, keeps the share link and never splits a surrogate pair or code span", () => {
		const analysis = flask("en");
		const emoji = "🧭📐🗺️";
		const huge = {
			...analysis,
			repo: { ...analysis.repo, fullName: `${"o".repeat(39)}/${"r".repeat(100)}` },
			map: {
				...analysis.map,
				headline: `${emoji.repeat(400)} \`src/flask/app.py\` ${"x".repeat(3000)}`,
				nodes: analysis.map.nodes.map((node) => ({ ...node, label: `${node.label} ${"🔧".repeat(120)}` })),
			},
		};
		const link = shareUrl({ owner: "pallets", name: "flask" }, "en", SHA, "http://127.0.0.1:8789");
		for (const summary of [summaryMarkdown(huge, "en", link), summaryMarkdown({ ...huge, map: { ...huge.map, headline: "short" } }, "ja", link)]) {
			expect(summary.length).toBeLessThanOrEqual(SUMMARY_MAX_CHARS);
			expect(summary.endsWith(`](${link})`)).toBe(true);
			expect(LONE_SURROGATE.test(summary)).toBe(false);
			for (const line of summary.split("\n")) expect((line.match(/`/g)?.length ?? 0) % 2).toBe(0);
			expect(summary).not.toMatch(/\*\*[^\n]*\*\*\n*\n\[/);
		}
	});

	it("clips at code point boundaries", () => {
		expect(clip("abc", 5)).toBe("abc");
		const clipped = clip("🧭".repeat(10), 7);
		expect(clipped.length).toBeLessThanOrEqual(7);
		expect(LONE_SURROGATE.test(clipped)).toBe(false);
		expect(clip("see `src/flask/app.py` now", 12)).toBe("see…");
	});
});
