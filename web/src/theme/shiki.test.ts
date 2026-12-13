import { expect, test } from "vitest";
import { highlightLines, languageOf } from "./shiki";

test("picks the grammar from the extension, and none for unknown files", () => {
	expect(languageOf("src/flask/app.py")).toBe("python");
	expect(languageOf("web/src/App.tsx")).toBe("tsx");
	expect(languageOf("Dockerfile")).toBe("docker");
	expect(languageOf("LICENSE")).toBeNull();
	expect(languageOf("notes.weird")).toBeNull();
});

test("one highlight carries both themes on every token", async () => {
	const lines = await highlightLines('def ping():\n    return "pong"', "app.py");
	expect(lines).toHaveLength(2);
	const pong = lines!.flat().find((token) => token.content === "pong");
	expect(pong?.htmlStyle).toMatchObject({ "--shiki-light": "#2D6A9F", "--shiki-dark": "#7CC6E0" });
	expect(lines!.flat().every((token) => token.htmlStyle?.["--shiki-light"] && token.htmlStyle?.["--shiki-dark"])).toBe(true);
	expect(await highlightLines("plain", "README")).toBeNull();
});
