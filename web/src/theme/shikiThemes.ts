import type { ThemeRegistration } from "shiki/core";

// TechStack 6.3: two minimal TextMate themes with the same scopes, so the light/dark switch is CSS only.
// Values mirror tokens.css; red is reserved for the Auditor (only diff deletions and invalid code use it).
interface Palette {
	sheet: string;
	ink1: string;
	ink2: string;
	ink3: string;
	string: string;
	number: string;
	inserted: string;
	deleted: string;
}

function drawingTheme(name: string, type: "light" | "dark", c: Palette): ThemeRegistration {
	return {
		name,
		type,
		colors: { "editor.background": c.sheet, "editor.foreground": c.ink1 },
		tokenColors: [
			{ scope: ["source", "variable", "variable.parameter"], settings: { foreground: c.ink1 } },
			{
				scope: ["keyword", "storage", "storage.type", "storage.modifier", "keyword.control", "entity.name.tag", "markup.heading"],
				settings: { foreground: c.ink1, fontStyle: "bold" },
			},
			{ scope: ["entity.name.function", "support.function", "meta.function-call"], settings: { foreground: c.ink1 } },
			{
				scope: ["entity.name.type", "entity.name.class", "support.type", "support.class", "entity.other.attribute-name"],
				settings: { foreground: c.ink2 },
			},
			{ scope: ["string", "string.template", "markup.underline.link"], settings: { foreground: c.string } },
			{
				scope: ["constant.numeric", "constant.language", "constant.character.escape", "string.regexp", "markup.inline.raw"],
				settings: { foreground: c.number },
			},
			{ scope: ["comment", "punctuation.definition.comment"], settings: { foreground: c.ink3, fontStyle: "italic" } },
			{ scope: ["punctuation", "keyword.operator", "meta.brace"], settings: { foreground: c.ink3 } },
			{ scope: ["markup.inserted"], settings: { foreground: c.inserted } },
			{ scope: ["markup.deleted", "invalid"], settings: { foreground: c.deleted } },
		],
	};
}

export const paperTheme = drawingTheme("repocrew-paper", "light", {
	sheet: "#FBFAF6",
	ink1: "#1C1B18",
	ink2: "#55524A",
	ink3: "#6B675F",
	string: "#2D6A9F",
	number: "#7A5C1E",
	inserted: "#2F6F45",
	deleted: "#B8361F",
});

export const blueprintTheme = drawingTheme("repocrew-blueprint", "dark", {
	sheet: "#132B44",
	ink1: "#E9EEF3",
	ink2: "#B3C3D3",
	ink3: "#8DA3B8",
	string: "#7CC6E0",
	number: "#E0B872",
	inserted: "#8ACB9F",
	deleted: "#F28B72",
});
