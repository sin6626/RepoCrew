import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { IDLE_ASK, type Ask, type AskExchange } from "../../lib/ask";
import type { Analysis } from "../../lib/contract.gen";
import type { RepoGraph } from "../../lib/graph";
import { AskComposer, AskConversation } from "./AskThread";

const SHA = "0123456789abcdef0123456789abcdef01234567";
const analysis = { repo: { owner: "pallets", name: "flask", fullName: "pallets/flask", commitSha: SHA } } as Analysis;
const graph = { nodes: [{ id: "app", data: { node: { label: "Flask app" } } }], citedLines: () => [] } as unknown as RepoGraph;
const turn = (runId: string, nodeId: string | null, text: string): AskExchange => ({
	runId,
	agent: "architect",
	nodeId,
	question: `q-${runId}`,
	answer: { agent: "architect", nodeId, text, citations: [{ path: "src/flask/app.py", startLine: 12, endLine: 30 }] },
});
const state = (over: Partial<Ask>): Ask => ({ ...IDLE_ASK, key: "pallets/flask@x", ask: () => {}, cancel: () => {}, ...over });

test("citations link to the analyzed commit; answer text never becomes a link", () => {
	const ask = state({ history: [turn("r1", "app", "See https://evil.example and `app.py`.")] });
	const html = renderToStaticMarkup(<AskConversation ask={ask} analysis={analysis} graph={graph} nodeId={null} lang="en" onSelect={() => {}} />);
	expect(html.match(/<a /g)).toHaveLength(1);
	expect(html).toContain(`href="https://github.com/pallets/flask/blob/${SHA}/src/flask/app.py#L12-L30"`);
	expect(html).toContain("See https://evil.example and");
});

test("a node drawer shows that node's turns and the question in flight", () => {
	const ask = state({
		history: [turn("r1", "app", "about app"), turn("r2", null, "about the repo")],
		pending: { agent: "scout", nodeId: "app", question: "next?", runId: "r3", streamingText: "So far" },
	});
	const html = renderToStaticMarkup(<AskConversation ask={ask} analysis={analysis} graph={graph} nodeId="app" lang="en" onSelect={() => {}} />);
	expect(html).toContain("about app");
	expect(html).not.toContain("about the repo");
	expect(html).toContain("So far");
	expect(html).toContain("Scout is answering…");
	expect(html).toContain("2 / 6");
});

test("a rate limit counts down on the button and keeps the box usable", () => {
	const html = renderToStaticMarkup(<AskComposer ask={state({ error: "client_rate_limited", retryAfterSec: 42 })} nodeId={null} lang="en" />);
	expect(html).toContain("Ask again in 42 s.");
	expect(html).toMatch(/<button type="submit" disabled=""[^>]*>Wait 42 s<\/button>/);
	expect(html).toContain('aria-checked="true"');
	expect(html).toContain("Ask Architect about design and data flow");
});
