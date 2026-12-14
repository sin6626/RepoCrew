// Test-only: the shared fixtures the Python side generates, loaded through Vite so tsc and vitest agree on them.
import type { Analysis, RunResponse, StageEvent } from "./contract.gen";
import type { Lang } from "./i18n";

const analyses = import.meta.glob("../../../shared/fixtures/analysis.*.json", { eager: true, import: "default" }) as Record<string, Analysis>;
const events = import.meta.glob("../../../shared/fixtures/events/*.json", { eager: true, import: "default" }) as Record<string, StageEvent[]>;
const errors = import.meta.glob("../../../shared/fixtures/errors/*.json", { eager: true, import: "default" }) as Record<string, { response: RunResponse }>;

const pick = <T>(files: Record<string, T>, name: string): T => {
	const key = Object.keys(files).find((path) => path.endsWith(`/${name}.json`));
	if (!key) throw new Error(`missing fixture ${name}`);
	return structuredClone(files[key]);
};

export const flask = (lang: Lang): Analysis => pick(analyses, `analysis.flask.${lang}`);
export const flaskPartial = (): Analysis => pick(analyses, "analysis.flask.partial.en");
export const escapeStringRegexp = (): Analysis => pick(analyses, "analysis.escape-string-regexp.en");
export const eventFixture = (name: "cold-start.en" | "localize.zh" | "partial.en"): StageEvent[] => pick(events, name);
export const errorFixtureCodes = (): string[] => Object.keys(errors).map((path) => path.split("/").pop()!.replace(/\.json$/, "")).sort();
