import type { HighlighterCore, LanguageInput, ThemedToken } from "shiki/core";
import { blueprintTheme, paperTheme } from "./shikiThemes";

// TechStack 6.3: shiki/core plus the JavaScript regex engine (no wasm), one grammar per dynamic import. Nothing here
// loads until a drawer shows code, so the first screen never requests Shiki.
const GRAMMARS: Record<string, LanguageInput> = {
	python: () => import("@shikijs/langs/python"),
	typescript: () => import("@shikijs/langs/typescript"),
	tsx: () => import("@shikijs/langs/tsx"),
	javascript: () => import("@shikijs/langs/javascript"),
	jsx: () => import("@shikijs/langs/jsx"),
	json: () => import("@shikijs/langs/json"),
	go: () => import("@shikijs/langs/go"),
	rust: () => import("@shikijs/langs/rust"),
	java: () => import("@shikijs/langs/java"),
	kotlin: () => import("@shikijs/langs/kotlin"),
	ruby: () => import("@shikijs/langs/ruby"),
	php: () => import("@shikijs/langs/php"),
	c: () => import("@shikijs/langs/c"),
	cpp: () => import("@shikijs/langs/cpp"),
	csharp: () => import("@shikijs/langs/csharp"),
	swift: () => import("@shikijs/langs/swift"),
	shellscript: () => import("@shikijs/langs/shellscript"),
	yaml: () => import("@shikijs/langs/yaml"),
	toml: () => import("@shikijs/langs/toml"),
	markdown: () => import("@shikijs/langs/markdown"),
	html: () => import("@shikijs/langs/html"),
	css: () => import("@shikijs/langs/css"),
	scss: () => import("@shikijs/langs/scss"),
	sql: () => import("@shikijs/langs/sql"),
	vue: () => import("@shikijs/langs/vue"),
	svelte: () => import("@shikijs/langs/svelte"),
	docker: () => import("@shikijs/langs/docker"),
};

const EXTENSIONS: Record<string, string> = {
	py: "python", pyi: "python", ts: "typescript", mts: "typescript", cts: "typescript", tsx: "tsx",
	js: "javascript", mjs: "javascript", cjs: "javascript", jsx: "jsx", json: "json", go: "go", rs: "rust",
	java: "java", kt: "kotlin", kts: "kotlin", rb: "ruby", php: "php", c: "c", h: "c", cc: "cpp", cpp: "cpp",
	hpp: "cpp", cxx: "cpp", cs: "csharp", swift: "swift", sh: "shellscript", bash: "shellscript", zsh: "shellscript",
	yml: "yaml", yaml: "yaml", toml: "toml", md: "markdown", mdx: "markdown", html: "html", htm: "html",
	css: "css", scss: "scss", sql: "sql", vue: "vue", svelte: "svelte",
};

/** The grammar for a path, by extension (and `Dockerfile` by name); `null` shows the code as plain text. */
export function languageOf(path: string): string | null {
	const name = path.split("/").pop() ?? "";
	if (/^dockerfile/i.test(name)) return "docker";
	const extension = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
	return EXTENSIONS[extension] ?? null;
}

let core: Promise<HighlighterCore> | null = null;

function highlighter(): Promise<HighlighterCore> {
	core ??= Promise.all([import("shiki/core"), import("shiki/engine/javascript")]).then(([{ createHighlighterCore }, { createJavaScriptRegexEngine }]) =>
		createHighlighterCore({ themes: [paperTheme, blueprintTheme], langs: [], engine: createJavaScriptRegexEngine({ forgiving: true }) }),
	);
	return core;
}

/**
 * Tokens for both themes at once: each carries `--shiki-light` and `--shiki-dark`, and tokens.css picks one by
 * `data-theme`. A theme switch is pure CSS, never a re-highlight. `null` when the language is unknown.
 */
export async function highlightLines(code: string, path: string): Promise<ThemedToken[][] | null> {
	const lang = languageOf(path);
	if (!lang) return null;
	const instance = await highlighter();
	if (!instance.getLoadedLanguages().includes(lang)) await instance.loadLanguage(GRAMMARS[lang]);
	return instance.codeToTokens(code, { lang, themes: { light: paperTheme, dark: blueprintTheme }, defaultColor: false }).tokens;
}
