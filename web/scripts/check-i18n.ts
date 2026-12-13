// PRD 7.3 and TechStack 5.2: the four dictionaries share one key set with no empty values, and components hold no CJK text.
// Runs under Node 24 directly (type stripping), from ops/check.sh.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { en } from "../src/i18n/en.ts";
import { ja } from "../src/i18n/ja.ts";
import { ko } from "../src/i18n/ko.ts";
import { zh } from "../src/i18n/zh.ts";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const problems: string[] = [];

function leaves(value: unknown, prefix = ""): Map<string, unknown> {
	if (typeof value !== "object" || value === null) return new Map([[prefix, value]]);
	return new Map(Object.entries(value).flatMap(([key, child]) => [...leaves(child, prefix ? `${prefix}.${key}` : key)]));
}

const dictionaries = { en, zh, ja, ko };
const reference = leaves(en);
for (const [lang, dictionary] of Object.entries(dictionaries)) {
	const entries = leaves(dictionary);
	for (const key of reference.keys()) if (!entries.has(key)) problems.push(`${lang}: missing key ${key}`);
	for (const [key, value] of entries) {
		if (!reference.has(key)) problems.push(`${lang}: extra key ${key}`);
		if (typeof value !== "string" || value.trim() === "") problems.push(`${lang}: empty value at ${key}`);
	}
}

// Han, kana, hangul and CJK punctuation. Components take every visible string from the dictionaries.
const CJK = /[\u3000-\u303f\u3040-\u30ff\u3130-\u318f\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/;
function scan(path: string): void {
	let entries: string[];
	try {
		entries = readdirSync(path);
	} catch {
		return; // no components yet
	}
	for (const name of entries) {
		const file = join(path, name);
		if (statSync(file).isDirectory()) {
			scan(file);
			continue;
		}
		readFileSync(file, "utf8")
			.split("\n")
			.forEach((line, index) => {
				if (CJK.test(line)) problems.push(`${relative(web, file)}:${index + 1}: CJK text belongs in src/i18n, not in components`);
			});
	}
}
scan(join(web, "src", "components"));

if (problems.length) {
	console.error(problems.join("\n"));
	console.error(`check-i18n: ${problems.length} problem(s)`);
	process.exit(1);
}
console.log(`check-i18n: ok (${reference.size} keys x ${Object.keys(dictionaries).length} languages)`);
