import { describe, expect, it } from "vitest";
import { agentProfileUrl, chatPrompt, fileUrl, lineAnchor } from "./links";

const repo = { owner: "pallets", name: "flask", commitSha: "49943b5a94413a530761350f04e896f76e8d620e" };
const base = `https://github.com/pallets/flask/blob/${repo.commitSha}`;

describe("fileUrl (PRD V7)", () => {
	it("pins the commit and encodes every path segment but keeps the slashes", () => {
		expect(fileUrl(repo, { path: "src/flask/app.py" })).toBe(`${base}/src/flask/app.py`);
		expect(fileUrl(repo, { path: "docs/my file #1?.md" })).toBe(`${base}/docs/my%20file%20%231%3F.md`);
		expect(fileUrl(repo, { path: "app/[id]/page.tsx" })).toBe(`${base}/app/%5Bid%5D/page.tsx`);
		expect(fileUrl(repo, { path: "说明/100%.md" })).toBe(`${base}/%E8%AF%B4%E6%98%8E/100%25.md`);
	});

	it("encodes owner and name too", () => {
		expect(fileUrl({ ...repo, owner: "a b", name: "c#d" }, { path: "x" })).toBe(`https://github.com/a%20b/c%23d/blob/${repo.commitSha}/x`);
	});

	it.each([
		[{}, ""],
		[{ startLine: null, endLine: null }, ""],
		[{ startLine: 12 }, "#L12"],
		[{ startLine: 12, endLine: null }, "#L12"],
		[{ startLine: null, endLine: 10 }, "#L10"],
		[{ endLine: 10 }, "#L10"],
		[{ startLine: 12, endLine: 30 }, "#L12-L30"],
		[{ startLine: 12, endLine: 12 }, "#L12"],
		[{ startLine: 30, endLine: 12 }, "#L30"],
	])("line anchor for %j is %j", (lines, anchor) => {
		expect(lineAnchor(lines)).toBe(anchor);
		expect(fileUrl(repo, { path: "a.py", ...lines })).toBe(`${base}/a.py${anchor}`);
		expect(fileUrl(repo, { path: "a.py", ...lines })).not.toContain("null");
	});
});

describe("other links", () => {
	it("builds the Agentverse profile and the chat prompt", () => {
		expect(agentProfileUrl("agent1qabc")).toBe("https://agentverse.ai/agents/details/agent1qabc/profile");
		expect(chatPrompt("pallets", "flask")).toBe("analyze pallets/flask");
	});
});
