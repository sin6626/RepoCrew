import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { Analysis } from "../../lib/contract.gen";
import { IDLE_DUEL, type RepoDuel } from "../../lib/duel";
import { MetricsTable, VerdictCard } from "./DuelReport";

const side = (owner: string, name: string, sha: string) => ({ repo: { owner, name, fullName: `${owner}/${name}`, commitSha: sha } }) as Analysis;
const A = side("pallets", "flask", "a".repeat(40));
const B = side("honojs", "hono", "b".repeat(40));
const duel = (over: Partial<RepoDuel>): RepoDuel => ({
	...IDLE_DUEL,
	pair: { a: { owner: "pallets", repo: "flask" }, b: { owner: "honojs", repo: "hono" } },
	a: A,
	b: B,
	swap: () => null,
	retry: () => {},
	...over,
});

test("the six metrics, ratio to 2 decimals and the cycle cap", () => {
	const html = renderToStaticMarkup(
		<MetricsTable
			duel={duel({ metricsA: { nodeCount: 10, edgeCount: 24, couplingRatio: 2.4, maxInDegree: 4, maxOutDegree: 9, cycleCount: 8 }, metricsB: { nodeCount: 8, edgeCount: 10, couplingRatio: 1.25, maxInDegree: 3, maxOutDegree: 3, cycleCount: 1000 } })}
			lang="en"
		/>,
	);
	const cells = [...html.matchAll(/<td class="[^"]*tabular-nums">([^<]*)<\/td>/g)].map((match) => match[1]);
	expect(cells).toEqual(["10", "8", "24", "10", "2.40", "1.25", "4", "3", "9", "3", "8", "1,000+"]);
});

test("the verdict is plain text and each side's evidence links its own commit", () => {
	const verdict = { summary: "See https://evil.example and `src/app.py`.", evidenceA: [{ path: "src/flask/app.py", startLine: 1, endLine: 9 }], evidenceB: [{ path: "src/context.ts" }] };
	const html = renderToStaticMarkup(<VerdictCard duel={duel({ phase: "done", verdict })} lang="en" />);
	expect(html.match(/<a /g)).toHaveLength(2);
	expect(html).toContain(`href="https://github.com/pallets/flask/blob/${"a".repeat(40)}/src/flask/app.py#L1-L9"`);
	expect(html).toContain(`href="https://github.com/honojs/hono/blob/${"b".repeat(40)}/src/context.ts"`);
	expect(html).toContain("See https://evil.example and");
});

test("a verdict refused by a limit counts down and keeps the retry disabled", () => {
	const html = renderToStaticMarkup(<VerdictCard duel={duel({ phase: "partial", verdictError: "client_rate_limited", retryAfterSec: 5 })} lang="en" />);
	expect(html).toMatch(/<button type="button" disabled=""[^>]*>.*Wait 5 s<\/button>/);
	expect(html).toContain("Retry the verdict in 5 s.");
});
