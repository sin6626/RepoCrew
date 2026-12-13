import { createHighlighterCore } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import { expect, test } from "vitest";
import { blueprintTheme, paperTheme } from "./shikiThemes";

test("one highlight carries both themes as CSS variables", async () => {
	const highlighter = await createHighlighterCore({
		themes: [paperTheme, blueprintTheme],
		langs: [import("@shikijs/langs/python")],
		engine: createJavaScriptRegexEngine(),
	});
	const html = highlighter.codeToHtml('def ping():\n    return "pong"  # reply', {
		lang: "python",
		themes: { light: paperTheme, dark: blueprintTheme },
		defaultColor: false,
	});
	expect(html).toContain('<span style="--shiki-light:#2D6A9F;--shiki-dark:#7CC6E0">pong</span>');
	expect(html).toContain('<span style="--shiki-light:#1C1B18;--shiki-light-font-weight:bold;--shiki-dark:#E9EEF3;--shiki-dark-font-weight:bold">def</span>');
	expect(html).toContain('<span style="--shiki-light:#6B675F;--shiki-light-font-style:italic;--shiki-dark:#8DA3B8;--shiki-dark-font-style:italic">  # reply</span>');
	expect(html).not.toMatch(/style="[^"]*(?<!-)color:/);
	highlighter.dispose();
});
