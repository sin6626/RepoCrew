import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { IDLE, replayState, type RepoRun, type RepoRunState } from "../../lib/run";
import { flask } from "../../lib/testFixtures";
import { ErrorCard } from "./ErrorCard";
import { RunStatus } from "./RunStatus";

const run = (state: Partial<RepoRunState>): RepoRun => ({ ...IDLE, phase: "failed", ...state, rerun: () => {}, retryAuditor: () => {} });
const card = (state: Partial<RepoRunState>) => renderToStaticMarkup(<ErrorCard run={run(state)} lang="en" onRetry={() => {}} />);

test("a refusal with a wait counts down on a disabled 44px Retry", () => {
	expect(card({ error: "client_rate_limited", retryAfterSec: 30 })).toMatch(/<button type="button" disabled="" class="[^"]*\bh-11\b[^"]*">Wait 30 s<\/button>/);
	// GitHub's limit has no retry in errors.ts; once its reset time is past, retrying is the way on.
	expect(card({ error: "github_rate_limited", retryAfterSec: 0 })).toMatch(/<button type="button" class="[^"]*\bh-11\b[^"]*">Retry<\/button>/);
});

test("offline and model errors offer a 44px Retry", () => {
	for (const error of ["backend_unavailable", "llm_unavailable"] as const) {
		const html = card({ error });
		expect(html).toMatch(/<button type="button" class="[^"]*\bh-11\b[^"]*">Retry<\/button>/);
		expect(html.match(/<button /g)).toHaveLength(1);
	}
});

test("until there is a drawing, a live run says what the crew is doing, with each expert's real state", () => {
	const stages = { ...IDLE.stages, scout: { ...IDLE.stages.scout, status: "done" as const, durationMs: 9700 }, architect: { ...IDLE.stages.architect, status: "started" as const } };
	const html = renderToStaticMarkup(<RunStatus run={run({ phase: "analyzing", isLive: true, error: null, stages })} lang="en" />);
	expect(html).toContain("Architect is drawing the system while Auditor checks it.");
	expect(html).toMatch(/data-status="done".*9\.7 s/);
	expect(html).toMatch(/data-status="started".*At work/);
	expect(renderToStaticMarkup(<RunStatus run={run({ phase: "failed", error: null })} lang="en" />)).toContain("Starting a new run…");
});

test("a replay, a run that is not followed, or a drawn map shows no progress (P7)", () => {
	expect(renderToStaticMarkup(<RunStatus run={{ ...replayState(flask("en"), false), rerun: () => {}, retryAuditor: () => {} }} lang="en" />)).toBe("");
	expect(renderToStaticMarkup(<RunStatus run={run({ phase: "scouting", isLive: false, error: null })} lang="en" />)).toBe("");
	expect(renderToStaticMarkup(<RunStatus run={run({ phase: "failed", error: "backend_unavailable" })} lang="en" />)).toBe("");
});
