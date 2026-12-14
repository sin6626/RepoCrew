import { describe, expect, it, vi } from "vitest";
import type { Api, EventsResult } from "./api";
import type { Analysis, RunRequest, RunResponse, StageEvent } from "./contract.gen";
import type { Lang } from "./i18n";
import { RepoRunController, type RepoRunState } from "./run";
import { eventFixture, flask, flaskPartial } from "./testFixtures";

const FLASK = { owner: "pallets", repo: "flask" };
const SHA = "49943b5a94413a530761350f04e896f76e8d620e";
const OTHER_SHA = "a".repeat(40);

/** A fake backend: KV answers, run answers, and an event log the test releases a few events at a time. */
function backend(options: { kv?: (lang: Lang) => Analysis | null; run?: (request: RunRequest) => RunResponse } = {}) {
	const posted: RunRequest[] = [];
	const log: StageEvent[] = [];
	let released = 0;
	const client: Api = {
		getAnalysis: vi.fn(async (_owner: string, _repo: string, lang: Lang) => options.kv?.(lang) ?? null),
		postRun: vi.fn(async (request: RunRequest) => {
			posted.push(request);
			return options.run?.(request) ?? { runId: "run_live" };
		}),
		postAsk: vi.fn(async () => ({ error: "backend_unavailable" as const })),
		postDuel: vi.fn(async () => ({ error: "backend_unavailable" as const })),
		getEvents: vi.fn(async (_runId: string, after: number): Promise<EventsResult> => {
			const visible = log.slice(0, released);
			const last = visible[visible.length - 1];
			return { ok: true, page: { events: visible.filter((event) => event.seq > after), done: last?.stage === "run" && last.status !== "started" } };
		}),
	};
	return {
		client,
		posted,
		script(events: StageEvent[]) {
			log.splice(0, log.length, ...events);
			released = 0;
		},
		release(count: number) {
			released = count;
		},
	};
}

async function until(controller: RepoRunController, check: (state: RepoRunState) => boolean): Promise<RepoRunState> {
	for (let i = 0; i < 300 && !check(controller.getSnapshot()); i += 1) await new Promise((resolve) => setTimeout(resolve, 2));
	expect(check(controller.getSnapshot())).toBe(true);
	return controller.getSnapshot();
}

function open(server: ReturnType<typeof backend>, lang: Lang = "en", sha: string | null = null): RepoRunController {
	const run = new RepoRunController(server.client, FLASK, { intervalMs: 1 });
	run.request(lang, sha);
	return run;
}

describe("useRepoRun state (RepoRunController)", () => {
	it("replays a preset from KV: no run, no notes, no live motion", async () => {
		const server = backend({ kv: (lang) => flask(lang) });
		const run = open(server);
		const state = await until(run, (s) => s.phase === "cached");
		expect(state).toMatchObject({ isLive: false, stale: false, notes: [], error: null, runId: null });
		expect(state.analysis?.runId).toBe("run_fixture_flask_cold");
		expect([state.map, state.audit]).toEqual([flask("en").map, flask("en").audit]);
		expect(state.stages.scout).toMatchObject({ status: "done", durationMs: flask("en").stages[0].durationMs });
		expect(server.client.postRun).not.toHaveBeenCalled();
	});

	it("follows a ?sha= deep link to POST /api/runs when KV's latest is another commit", async () => {
		const server = backend({ kv: () => flask("en") });
		const run = open(server, "en", OTHER_SHA);
		await until(run, (s) => s.isLive);
		expect(server.posted).toEqual([{ repo: "pallets/flask", lang: "en", sha: OTHER_SHA }]);

		const pinned = backend({ kv: () => flask("en") });
		const same = open(pinned, "en", SHA);
		await until(same, (s) => s.phase === "cached");
		expect(pinned.posted).toEqual([]);
	});

	it("switching language asks for the new language on the same commit", async () => {
		const newer = { ...flask("zh"), repo: { ...flask("zh").repo, commitSha: OTHER_SHA } };
		const server = backend({ kv: () => newer, run: () => ({ analysis: flask("zh") }) });
		const run = open(server, "zh", SHA);
		const state = await until(run, (s) => s.phase === "cached");
		expect(server.posted).toEqual([{ repo: "pallets/flask", lang: "zh", sha: SHA }]);
		expect([state.analysis?.lang, state.analysis?.repo.commitSha]).toEqual(["zh", SHA]);
	});

	it("streams a cold start: Scout, then the map at Architect's done, then the audit at Auditor's done", async () => {
		const server = backend();
		const fixture = eventFixture("cold-start.en");
		// The fixture finishes Auditor first; replay Architect first to see the map arrive alone.
		const [e0, e1, e2, e3, e4, auditorDone, architectDone, runDone] = fixture;
		server.script([e0, e1, e2, e3, e4, { ...architectDone, seq: 5 }, { ...auditorDone, seq: 6 }, runDone]);
		const run = open(server);
		await until(run, (s) => s.isLive && s.runId === "run_live");
		expect(server.posted).toEqual([{ repo: "pallets/flask", lang: "en" }]);

		server.release(3);
		let state = await until(run, (s) => s.stages.scout.status === "done");
		expect([state.phase, state.map, state.audit, state.notes.length]).toEqual(["analyzing", null, null, 2]);
		expect(state.stages.scout.durationMs).toBe(e2.elapsedMs - e1.elapsedMs);

		server.release(6);
		state = await until(run, (s) => s.map !== null);
		expect([state.audit, state.stages.architect.status, state.stages.auditor.status, state.phase]).toEqual([null, "done", "started", "analyzing"]);

		server.release(7);
		state = await until(run, (s) => s.audit !== null);
		expect(state.analysis).toBeNull();

		server.release(8);
		state = await until(run, (s) => s.phase === "done");
		expect(state).toMatchObject({ isLive: true, stale: false, error: null });
		expect(state.analysis).toEqual(runDone.analysis);
		expect(state.notes.map((note) => note.seq)).toEqual(fixture.filter((event) => event.line).map((event) => event.seq).sort((a, b) => a - b));
	});

	it("shows a stale cache when GitHub is rate-limited", async () => {
		const server = backend({ run: () => ({ analysis: flask("en"), stale: true }) });
		const run = open(server);
		const state = await until(run, (s) => s.phase === "stale");
		expect(state).toMatchObject({ stale: true, isLive: false });
	});

	it("retryAuditor() keeps the map, reruns only the Auditor on the same commit and completes the result", async () => {
		const partial = flaskPartial();
		const done = flask("en");
		const server = backend({ kv: () => partial });
		const run = open(server);
		await until(run, (s) => s.phase === "cached" && s.analysis?.status === "partial");
		const auditor = { runId: "run_live", agentAddress: partial.stages[2].agentAddress, line: "Reviewing", elapsedMs: 0 } as const;
		server.script([
			{ ...auditor, seq: 0, stage: "run", status: "started", agentAddress: "agent1qcoordinator", line: null },
			{ ...auditor, seq: 1, stage: "auditor", status: "started" },
			{ ...auditor, seq: 2, stage: "auditor", status: "done", elapsedMs: 4000, result: done.audit },
			{ ...auditor, seq: 3, stage: "run", status: "done", runStatus: "done", analysis: { ...done, runId: "run_live" }, line: null },
		]);
		run.retryAuditor();
		let state = await until(run, (s) => s.isLive && s.runId === "run_live");
		expect(server.posted.at(-1)).toEqual({ repo: "pallets/flask", lang: "en", sha: partial.repo.commitSha, retry: "auditor" });
		expect([state.map, state.audit, state.phase, state.stages.auditor.status, state.stages.architect.status]).toEqual([partial.map, null, "analyzing", "pending", "done"]);
		server.release(4);
		state = await until(run, (s) => s.phase === "done");
		expect(state.audit).toEqual(done.audit);
		expect(state.analysis?.runId).toBe("run_live");
	});

	it("a refused rerun keeps the result and reports the wait", async () => {
		const server = backend({ kv: () => flask("en"), run: (request) => (request.force ? { error: "client_rate_limited", retryAfterSec: 412 } : { runId: "x" }) });
		const run = open(server);
		await until(run, (s) => s.phase === "cached");
		run.rerun();
		const state = await until(run, (s) => s.error !== null);
		expect(server.posted).toEqual([{ repo: "pallets/flask", lang: "en", force: true }]);
		expect(state).toMatchObject({ phase: "cached", error: "client_rate_limited", retryAfterSec: 412 });
		expect(state.analysis?.runId).toBe("run_fixture_flask_cold");
	});

	it("an accepted rerun goes live from scratch", async () => {
		const server = backend({ kv: () => flask("en") });
		server.script(eventFixture("cold-start.en"));
		const run = open(server);
		await until(run, (s) => s.phase === "cached");
		run.rerun();
		let state = await until(run, (s) => s.isLive);
		expect([state.map, state.analysis, state.phase]).toEqual([null, null, "scouting"]);
		server.release(8);
		state = await until(run, (s) => s.phase === "done");
		expect(state.isLive).toBe(true);
	});

	it("a failed run reports its error code", async () => {
		const server = backend();
		const [started, scoutStarted] = eventFixture("cold-start.en");
		server.script([started, scoutStarted, { ...scoutStarted, seq: 2, status: "timeout", error: "agent_timeout" }, { ...started, seq: 3, status: "failed", runStatus: "failed", error: "agent_timeout" }]);
		server.release(4);
		const run = open(server);
		const state = await until(run, (s) => s.phase === "failed");
		expect([state.error, state.stages.scout.status]).toEqual(["agent_timeout", "timeout"]);
	});

	it("keeps Scout's summary from Scout's done on, also when Architect fails after the Auditor finished", async () => {
		const server = backend();
		const [started, scoutStarted, scoutDone, architectStarted, auditorStarted, auditorDone] = eventFixture("cold-start.en");
		server.script([
			started,
			scoutStarted,
			scoutDone,
			architectStarted,
			auditorStarted,
			auditorDone,
			{ ...architectStarted, seq: 6, status: "timeout", error: "agent_timeout", line: null },
			{ ...started, seq: 7, status: "failed", runStatus: "failed", error: "agent_timeout", line: null },
		]);
		const run = open(server);
		server.release(4);
		let state = await until(run, (s) => s.phase === "analyzing");
		expect(state.scout).toEqual(scoutDone.result);
		expect(state.scout?.repo.commitSha).toBe(SHA);
		server.release(8);
		state = await until(run, (s) => s.phase === "failed");
		expect([state.error, state.stages.architect.status, state.analysis, state.map]).toEqual(["agent_timeout", "timeout", null, null]);
		expect(state.scout).toEqual(scoutDone.result);
		expect(state.audit).toEqual(auditorDone.result);
	});

	it("takes Scout's summary from a replayed or finished analysis too", async () => {
		const replay = open(backend({ kv: () => flask("en") }));
		expect((await until(replay, (s) => s.phase === "cached")).scout).toEqual(flask("en").scout);
	});

	describe("switching language on the same repository (PRD 7.5, 5.7)", () => {
		const zhLocalize = () => eventFixture("localize.zh");

		async function englishFirst(options: Parameters<typeof backend>[0]) {
			const server = backend(options);
			const run = open(server, "en");
			await until(run, (s) => s.phase === "cached" && s.analysis?.lang === "en");
			return { server, run };
		}

		it("keeps the English map on screen while zh localizes, then replaces everything with zh", async () => {
			const { server, run } = await englishFirst({ kv: (lang) => (lang === "en" ? flask("en") : null) });
			server.script(zhLocalize());
			run.request("zh", SHA);
			let state = await until(run, (s) => s.isLive && s.runId === "run_live");
			expect(server.posted.at(-1)).toEqual({ repo: "pallets/flask", lang: "zh", sha: SHA });
			expect([state.map, state.analysis?.lang, state.scout, state.notes, state.error]).toEqual([flask("en").map, "en", flask("en").scout, [], null]);
			expect(state.stages.scout.status).toBe("pending");
			server.release(4);
			state = await until(run, (s) => s.phase === "localizing");
			expect([state.map, state.analysis?.lang]).toEqual([flask("en").map, "en"]);
			server.release(7);
			state = await until(run, (s) => s.phase === "done");
			expect([state.analysis?.lang, state.map, state.audit, state.error]).toEqual(["zh", zhLocalize()[6].analysis!.map, zhLocalize()[6].analysis!.audit, null]);
		});

		it("falls back to the whole English result when the zh localize run fails, never half translated", async () => {
			const { server, run } = await englishFirst({ kv: (lang) => (lang === "en" ? flask("en") : null) });
			const [started, skipped, architectStarted, auditorStarted, , architectDone] = zhLocalize();
			server.script([
				started,
				skipped,
				architectStarted,
				auditorStarted,
				{ ...architectDone, seq: 4 },
				{ ...auditorStarted, seq: 5, status: "failed", error: "llm_invalid_output", line: null },
				{ ...started, seq: 6, status: "failed", runStatus: "failed", error: "llm_invalid_output", line: null },
			]);
			server.release(7);
			run.request("zh", SHA);
			const state = await until(run, (s) => s.phase === "failed");
			expect(state.error).toBe("llm_invalid_output");
			expect([state.analysis, state.map, state.audit, state.scout]).toEqual([flask("en"), flask("en").map, flask("en").audit, flask("en").scout]);
			expect(state.stages.auditor.status).toBe("failed");
		});

		it("keeps the English result and reports the wait when the switch is refused", async () => {
			const { run } = await englishFirst({ kv: (lang) => (lang === "en" ? flask("en") : null), run: () => ({ error: "client_rate_limited", retryAfterSec: 30 }) });
			run.request("ja", SHA);
			const state = await until(run, (s) => s.phase === "failed");
			expect(state).toMatchObject({ error: "client_rate_limited", retryAfterSec: 30, isLive: false });
			expect([state.analysis?.lang, state.map, state.audit]).toEqual(["en", flask("en").map, flask("en").audit]);
		});

		it("serves a cached language straight away", async () => {
			const { run } = await englishFirst({ kv: (lang) => flask(lang) });
			run.request("ko", SHA);
			const state = await until(run, (s) => s.analysis?.lang === "ko");
			expect([state.phase, state.map, state.error]).toEqual(["cached", flask("ko").map, null]);
		});

		it("starts empty when the switch points at another commit", async () => {
			const { server, run } = await englishFirst({ kv: (lang) => (lang === "en" ? flask("en") : null) });
			server.client.postRun = vi.fn(() => new Promise<RunResponse>(() => {}));
			run.request("zh", OTHER_SHA);
			const state = await until(run, (s) => s.phase === "resolving");
			expect([state.analysis, state.map, state.scout]).toEqual([null, null, null]);
		});
	});

	it("an answer for an older request never overwrites a newer one", async () => {
		let answer: (value: Analysis | null) => void = () => {};
		const server = backend({ run: () => ({ error: "client_rate_limited", retryAfterSec: 9 }) });
		server.client.getAnalysis = vi.fn(() => new Promise<Analysis | null>((resolve) => (answer = resolve)));
		const run = open(server);
		run.rerun();
		await until(run, (s) => s.error === "client_rate_limited");
		answer(flask("en"));
		await new Promise((resolve) => setTimeout(resolve, 10));
		expect(run.getSnapshot()).toMatchObject({ phase: "failed", error: "client_rate_limited", analysis: null });

		const disposed = open(backend({ kv: () => flask("en") }));
		disposed.dispose();
		await new Promise((resolve) => setTimeout(resolve, 10));
		expect(disposed.getSnapshot().phase).toBe("resolving");
	});
});
