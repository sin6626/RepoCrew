import { describe, expect, it } from "vitest";
import { parseRepoInput } from "./repoInput";

describe("parseRepoInput (V1-01)", () => {
	it.each([
		["https://github.com/pallets/flask", null],
		["github.com/pallets/flask", null],
		["pallets/flask", null],
		["https://github.com/pallets/flask/tree/main", "main"],
		["http://github.com/pallets/flask", null],
		["https://www.github.com/Pallets/Flask/", null],
		["  github.com/pallets/flask.git  ", null],
		["https://github.com/pallets/flask/tree/release/3.1.x", "release/3.1.x"],
	])("accepts %s", (text, ref) => {
		expect(parseRepoInput(text)).toEqual({ ok: true, owner: "pallets", repo: "flask", ref });
	});

	it.each([
		"https://gitlab.com/a/b",
		"http://localhost/a/b",
		"a b",
		"http://localhost/foo",
		"https://localhost/a/tree/main",
		"https://intranet/repo",
		"www.evil/repo",
		"https://github.com/pallets",
		"pallets/..",
		"-pallets/flask",
		"pallets/flask/issues/1",
		"",
	])("rejects %j without a request", (text) => {
		expect(parseRepoInput(text)).toEqual({ ok: false, error: "invalid_input" });
	});
});
