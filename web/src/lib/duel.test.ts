import { describe, expect, it, vi } from "vitest";
import type { Api, EventsResult } from "./api";
import type { Analysis, DuelApiRequest, DuelMetrics, DuelResult, JobResponse, StageEvent } from "./contract.gen";
import { CYCLE_LIMIT, DUEL_PRESETS, DuelController, type DuelPair, type RepoDuelState, computeMapMetrics, countCycles, flipDuel, pairKey, samePair, swapPair } from "./duel";
import { duelHref, parseRoute } from "./route";
import { escapeStringRegexp, flask, flaskPartial } from "./testFixtures";

interface MetricsCase {
	name: string;
	nodes: string[];
	edges: [string, string][];
	metrics: DuelMetrics;
}

const shared = import.meta.glob("../../../shared/fixtures/duel-metrics.json", { eager: true, import: "default" }) as Record<string, { maps: MetricsCase[]; analyses: Record<string, DuelMetrics> }>;
const CASES = Object.values(shared)[0];

const compact = (nodes: string[], edges: [string, string][]) => ({ nodes: nodes.map((id) => ({ id })), edges: edges.map(([from, to]) => ({ from, to })) });

describe("computeMapMetrics (PRD V3-01), the same numbers as agents/repocrew/duel.py", () => {
	it.each(CASES.maps.map((c) => [c.name, c] as const))("%s", (_name, c) => {
		expect(computeMapMetrics(compact(c.nodes, c.edges))).toEqual(c.metrics);
	});

	it("matches the hand count for the shared analyses", () => {
		expect(computeMapMetrics(flask("en").map)).toEqual(CASES.analyses["analysis.flask.en"]);
		expect(computeMapMetrics(flaskPartial().map)).toEqual(CASES.analyses["analysis.flask.en"]);
		expect(computeMapMetrics(escapeStringRegexp().map)).toEqual(CASES.analyses["analysis.escape-string-regexp.en"]);
		for (const lang of ["zh", "ja", "ko"] as const) expect(computeMapMetrics(flask(lang).map)).toEqual(CASES.analyses["analysis.flask.en"]);
	});

	it("counts every simple cycle once, in any node order, like a brute force", () => {
		let seed = 20261214;
		const random = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
		const bruteForce = (nodes: string[], pairs: Set<string>): number => {
			let count = 0;
			const sorted = [...nodes].sort();
			const visit = (ring: string[], rest: string[]) => {
				const closes = ring.every((node, i) => pairs.has(JSON.stringify([node, ring[(i + 1) % ring.length]])));
				if (closes) count += 1;
				for (const next of rest) visit([...ring, next], rest.filter((node) => node !== next));
			};
			sorted.forEach((first, i) => visit([first], sorted.slice(i + 1)));
			return count;
		};
		for (let trial = 0; trial < 300; trial += 1) {
			const nodes = Array.from({ length: 1 + Math.floor(random() * 6) }, (_, i) => `n${i}`);
			const pairs = new Set(nodes.flatMap((a) => nodes.filter(() => random() < 0.35).map((b) => JSON.stringify([a, b]))));
			const expected = bruteForce(nodes, pairs);
			for (const order of [nodes, [...nodes].reverse()]) {
				const successors = new Map(order.map((node) => [node, [...pairs].map((pair) => JSON.parse(pair) as [string, string]).filter(([a]) => a === node).map(([, b]) => b)]));
				expect(countCycles(order, successors)).toBe(expected);
			}
		}
	});

	it("stops a hostile complete graph at the cycle limit quickly", () => {
		const nodes = Array.from({ length: 12 }, (_, i) => `n${i}`);
		const started = performance.now();
		const metrics = computeMapMetrics(compact(nodes, nodes.flatMap((a) => nodes.map((b) => [a, b] as [string, string]))));
		expect([metrics.cycleCount, metrics.edgeCount]).toEqual([CYCLE_LIMIT, 144]);
		expect(performance.now() - started).toBeLessThan(1000);
	});
});

describe("duel pairs and routes", () => {
	const pair: DuelPair = { a: { owner: "pallets", repo: "flask" }, b: { owner: "honojs", repo: "hono" } };

	it("parses /duel and /duel/:o1/:r1/vs/:o2/:r2 and builds the same URLs", () => {
		expect(parseRoute("/duel", "?lang=ja")).toEqual({ name: "duel", pair: null, lang: "ja" });
		expect(parseRoute("/duel/", "")).toEqual({ name: "duel", pair: null, lang: null });
		expect(parseRoute("/duel/Pallets/Flask/vs/honojs/hono/", "?lang=zh-TW")).toEqual({ name: "duel", pair, lang: "zh" });
		for (const lang of [null, "ko"] as const) {
			const url = new URL(duelHref(pair, lang), "https://repocrew.sin6626.me");
			expect(parseRoute(url.pathname, url.search)).toEqual({ name: "duel", pair, lang });
		}
		expect(duelHref(pair, "en")).toBe("/duel/pallets/flask/vs/honojs/hono?lang=en");
		expect(duelHref(null, "en")).toBe("/duel?lang=en");
		expect(duelHref({ a: { owner: "a", repo: "b.c" }, b: { owner: "d", repo: "e_f" } })).toBe("/duel/a/b.c/vs/d/e_f");
	});

	it("sends anything but two repositories to not found", () => {
		for (const path of ["/duel/pallets/flask", "/duel/pallets/flask/vs/hono", "/duel/pallets/flask/versus/honojs/hono", "/duel/-bad/x/vs/honojs/hono", "/duel/pallets/../vs/honojs/hono", "/duel/a/b/vs/c/d/e"]) {
			expect(parseRoute(path, "").name).toBe("not_found");
		}
	});

	it("swaps, compares and keys pairs regardless of case", () => {
		expect(swapPair(pair)).toEqual({ a: pair.b, b: pair.a });
		expect(samePair(pair, { a: { owner: "PALLETS", repo: "Flask" }, b: { owner: "honojs", repo: "HONO" } })).toBe(true);
		expect(samePair(pair, swapPair(pair))).toBe(false);
		expect(pairKey(pair)).toBe("pallets/flask vs honojs/hono");
		expect(DUEL_PRESETS).toHaveLength(3);
		for (const preset of DUEL_PRESETS) expect(parseRoute(duelHref(preset), "")).toEqual({ name: "duel", pair: preset, lang: null });
	});
});

// DuelController --------------------------------------------------------------------------------------------------

const PAIR: DuelPair = { a: { owner: "pallets", repo: "flask" }, b: { owner: "sindresorhus", repo: "escape-string-regexp" } };

function duelResult(runId: string, a: Analysis, b: Analysis, status: DuelResult["status"] = "done"): DuelResult {
	const done = status === "done";
	return {
		runId,
		status,
		lang: a.lang,
		repoA: a,
		repoB: b,
		metricsA: computeMapMetrics(a.map),
		metricsB: computeMapMetrics(b.map),
		verdict: done ? { summary: `Flask is central (${a.lang}).`, evidenceA: [a.map.nodes[0].files[0]], evidenceB: [b.map.nodes[0].files[0]] } : null,
		stage: { stage: "auditor", agentAddress: "agent1qauditor", status: done ? "done" : "timeout", startedAt: "2026-12-14T10:00:00.000+00:00", durationMs: 1200, model: "asi1-mini", provider: "asi-one", error: done ? null : "agent_timeout" },
		createdAt: "2026-12-14T10:00:02.000+00:00",
	};
}

function duelEvents(runId: string, end: Partial<StageEvent>, live = false): StageEvent[] {
	const at = (seq: number, stage: StageEvent["stage"], status: StageEvent["status"], extra: Partial<StageEvent> = {}): StageEvent => ({ runId, seq, stage, status, agentAddress: `agent1q${stage}`, elapsedMs: seq * 10, ...extra });
	return [
		at(0, "run", "started"),
		at(1, "scout", live ? "started" : "skipped", { line: live ? "`pallets/flask` · Reading `pallets/flask@49943b5` from GitHub." : "`pallets/flask`: map ready from the cache, 10 modules, 24 data flows." }),
		at(2, "scout", "skipped", { line: "`sindresorhus/escape-string-regexp`: map ready from the cache, 3 modules, 2 data flows." }),
		at(3, "auditor", live ? "started" : "skipped", { line: "Comparing the architecture of `pallets/flask` and `sindresorhus/escape-string-regexp`." }),
		at(4, "run", end.status ?? "done", end),
	];
}

/** A fake edge: KV answers from `kv`, postDuel from `reply`, and each run's events come out as far as `release` allows. */
function backend(kv: Record<string, Analysis> = {}, reply: (request: DuelApiRequest) => JobResponse = () => ({ runId: "run_1" })) {
	const duels: DuelApiRequest[] = [];
	const signals: AbortSignal[] = [];
	const runs = new Map<string, { events: StageEvent[]; released: number }>();
	const client = {
		getAnalysis: vi.fn(async (owner: string, repo: string, lang: string) => kv[`${owner}/${repo}:${lang}`] ?? null),
		postDuel: vi.fn(async (request: DuelApiRequest, signal?: AbortSignal) => {
			duels.push(request);
			if (signal) signals.push(signal);
			return reply(request);
		}),
		getEvents: vi.fn(async (runId: string, after: number): Promise<EventsResult> => {
			const run = runs.get(runId) ?? { events: [], released: 0 };
			const visible = run.events.slice(0, run.released);
			const last = visible[visible.length - 1];
			return { ok: true, page: { events: visible.filter((event) => event.seq > after), done: last?.stage === "run" && last.status !== "started" } };
		}),
	} as unknown as Api;
	return {
		client,
		duels,
		signals,
		script(runId: string, events: StageEvent[], released = events.length) {
			runs.set(runId, { events, released });
		},
		release(runId: string, released: number) {
			runs.get(runId)!.released = released;
		},
	};
}

const warm = (lang: "en" | "zh" = "en") => ({ [`pallets/flask:${lang}`]: flask(lang), [`sindresorhus/escape-string-regexp:${lang}`]: { ...escapeStringRegexp(), lang } });

async function until(controller: DuelController, check: (state: RepoDuelState) => boolean): Promise<RepoDuelState> {
	for (let i = 0; i < 300 && !check(controller.getSnapshot()); i += 1) await new Promise((resolve) => setTimeout(resolve, 2));
	expect(check(controller.getSnapshot())).toBe(true);
	return controller.getSnapshot();
}

function open(server: ReturnType<typeof backend>, pair: DuelPair = PAIR, lang: "en" | "zh" = "en") {
	const controller = new DuelController(server.client, { intervalMs: 1 });
	controller.setTarget(pair, lang);
	return controller;
}

describe("DuelController (PRD V3-01)", () => {
	it("shows both drawings and metrics from KV before the verdict, then the verdict", async () => {
		const server = backend(warm());
		const result = duelResult("run_1", flask("en"), escapeStringRegexp());
		server.script("run_1", duelEvents("run_1", { runStatus: "done", duel: result }), 2);
		const duel = open(server);
		let state = await until(duel, (s) => s.a !== null && s.b !== null && s.notes.length === 1);
		expect(state).toMatchObject({ phase: "running", runId: "run_1", verdict: null, isLive: false });
		expect(state.metricsA).toEqual(CASES.analyses["analysis.flask.en"]);
		expect(state.metricsB).toEqual(CASES.analyses["analysis.escape-string-regexp.en"]);
		expect(server.duels).toEqual([{ a: "pallets/flask", b: "sindresorhus/escape-string-regexp", lang: "en" }]);
		server.release("run_1", 99);
		state = await until(duel, (s) => s.phase === "done");
		expect(state).toMatchObject({ verdict: result.verdict, stage: result.stage, verdictError: null, error: null, isLive: false });
		expect(state.notes.map((note) => note.seq)).toEqual([1, 2, 3]);
		expect(duel.getSnapshot()).toBe(state);
	});

	it("marks a duel live only when agents actually worked on it", async () => {
		const server = backend();
		server.script("run_1", duelEvents("run_1", { runStatus: "done", duel: duelResult("run_1", flask("en"), escapeStringRegexp()) }, true), 2);
		const duel = open(server);
		expect(await until(duel, (s) => s.notes.length === 1)).toMatchObject({ phase: "running", isLive: true, a: null });
		server.release("run_1", 99);
		expect(await until(duel, (s) => s.phase === "done")).toMatchObject({ isLive: true, a: flask("en") });
	});

	it("keeps both drawings when the backend is offline, then a retry brings the verdict", async () => {
		let online = false;
		const server = backend(warm(), () => (online ? { runId: "run_2" } : { error: "backend_unavailable" }));
		const duel = open(server);
		const state = await until(duel, (s) => s.phase === "partial");
		expect(state).toMatchObject({ verdictError: "backend_unavailable", error: null, verdict: null, a: flask("en"), b: escapeStringRegexp() });
		expect(state.metricsA?.cycleCount).toBe(8);
		online = true;
		server.script("run_2", duelEvents("run_2", { runStatus: "done", duel: duelResult("run_2", flask("en"), escapeStringRegexp()) }));
		duel.retry();
		expect(duel.getSnapshot()).toMatchObject({ phase: "loading", a: flask("en") });
		expect(await until(duel, (s) => s.phase === "done")).toMatchObject({ verdictError: null, runId: "run_2" });
		expect(server.duels).toHaveLength(2);
	});

	it("fails without both drawings, and reports the wait of a refusal", async () => {
		const offline = open(backend({ "pallets/flask:en": flask("en") }, () => ({ error: "backend_unavailable" })));
		expect(await until(offline, (s) => s.phase === "failed")).toMatchObject({ error: "backend_unavailable", verdictError: null, a: flask("en"), b: null });
		const limited = open(backend(warm(), () => ({ error: "client_rate_limited", retryAfterSec: 42 })));
		expect(await until(limited, (s) => s.phase === "partial")).toMatchObject({ verdictError: "client_rate_limited", retryAfterSec: 42 });
	});

	it("takes a failed duel run as failed, or partial when KV had both sides", async () => {
		const cold = backend();
		cold.script("run_1", duelEvents("run_1", { status: "failed", runStatus: "failed", error: "repo_not_found" }));
		expect(await until(open(cold), (s) => s.phase === "failed")).toMatchObject({ error: "repo_not_found", notes: expect.any(Array) });
		const kept = backend(warm());
		kept.script("run_1", duelEvents("run_1", { status: "failed", runStatus: "failed", error: "agent_timeout" }));
		expect(await until(open(kept), (s) => s.phase === "partial")).toMatchObject({ verdictError: "agent_timeout", a: flask("en") });
	});

	it("shows a partial duel result with its metrics and the reason the verdict is missing", async () => {
		const server = backend();
		const result = duelResult("run_1", flask("en"), escapeStringRegexp(), "partial");
		server.script("run_1", duelEvents("run_1", { runStatus: "partial", duel: result }, true));
		const state = await until(open(server), (s) => s.phase === "partial");
		expect(state).toMatchObject({ verdict: null, verdictError: "agent_timeout", metricsA: result.metricsA, metricsB: result.metricsB, b: escapeStringRegexp() });
	});

	it("passes on the wait of a verdict a limit refused after both sides came from caches", async () => {
		const server = backend(warm());
		const partial = duelResult("run_1", flask("en"), escapeStringRegexp(), "partial");
		const refused: DuelResult = { ...partial, stage: { ...partial.stage!, status: "failed", durationMs: 0, error: "client_rate_limited" }, retryAfterSec: 500 };
		server.script("run_1", duelEvents("run_1", { runStatus: "partial", duel: refused }));
		const duel = open(server);
		const state = await until(duel, (s) => s.phase === "partial");
		expect(state).toMatchObject({ verdict: null, verdictError: "client_rate_limited", retryAfterSec: 500, error: null, isLive: false, a: flask("en") });
		duel.swap();
		expect(duel.getSnapshot()).toMatchObject({ verdictError: "client_rate_limited", retryAfterSec: 500, a: escapeStringRegexp() });
		const done = backend(warm());
		done.script("run_1", duelEvents("run_1", { runStatus: "done", duel: { ...duelResult("run_1", flask("en"), escapeStringRegexp()), retryAfterSec: null } }));
		expect(await until(open(done), (s) => s.phase === "done")).toMatchObject({ retryAfterSec: null, verdictError: null });
	});

	it("swaps sides on screen without asking again, also when the URL follows", async () => {
		const server = backend(warm());
		const result = duelResult("run_1", flask("en"), escapeStringRegexp());
		server.script("run_1", duelEvents("run_1", { runStatus: "done", duel: result }));
		const duel = open(server);
		const before = await until(duel, (s) => s.phase === "done");
		const next = duel.swap();
		expect(next).toEqual(swapPair(PAIR));
		const after = duel.getSnapshot();
		expect(after).toEqual(flipDuel(before));
		expect(after).toMatchObject({ pair: swapPair(PAIR), a: escapeStringRegexp(), b: flask("en"), metricsA: result.metricsB, metricsB: result.metricsA });
		expect(after.verdict).toEqual({ ...result.verdict, evidenceA: result.verdict!.evidenceB, evidenceB: result.verdict!.evidenceA });
		duel.setTarget(next, "en");
		expect(duel.getSnapshot()).toBe(after);
		duel.setTarget(PAIR, "en");
		expect(duel.getSnapshot()).toEqual(before);
		expect(server.duels).toHaveLength(1);
		expect(duelHref(next, "en")).toBe("/duel/sindresorhus/escape-string-regexp/vs/pallets/flask?lang=en");
	});

	it("keeps a swap made while the duel still runs", async () => {
		const server = backend();
		const result = duelResult("run_1", flask("en"), escapeStringRegexp());
		server.script("run_1", duelEvents("run_1", { runStatus: "done", duel: result }), 1);
		const duel = open(server);
		await until(duel, (s) => s.phase === "running");
		duel.swap();
		server.release("run_1", 99);
		const state = await until(duel, (s) => s.phase === "done");
		expect(state).toMatchObject({ pair: swapPair(PAIR), a: escapeStringRegexp(), b: flask("en") });
		expect(state.verdict?.evidenceA).toEqual(result.verdict!.evidenceB);
	});

	it("keeps the drawings on screen while another language loads", async () => {
		const server = backend({ ...warm(), ...warm("zh") }, (request) => ({ runId: `run_${request.lang}` }));
		server.script("run_en", duelEvents("run_en", { runStatus: "done", duel: duelResult("run_en", flask("en"), escapeStringRegexp()) }));
		server.script("run_zh", duelEvents("run_zh", { runStatus: "done", duel: duelResult("run_zh", flask("zh"), { ...escapeStringRegexp(), lang: "zh" }) }), 0);
		const duel = open(server);
		const english = await until(duel, (s) => s.phase === "done");
		duel.setTarget(PAIR, "zh");
		const loading = duel.getSnapshot();
		expect(loading).toMatchObject({ phase: "loading", a: english.a, verdict: english.verdict });
		expect(await until(duel, (s) => s.a?.lang === "zh" && s.phase === "running")).toMatchObject({ verdict: english.verdict });
		server.release("run_zh", 99);
		expect((await until(duel, (s) => s.phase === "done")).verdict?.summary).toBe("Flask is central (zh).");
		expect(server.duels.map((request) => request.lang)).toEqual(["en", "zh"]);
	});

	it("ignores a late answer for the previous pair and aborts it", async () => {
		const other: DuelPair = { a: { owner: "honojs", repo: "hono" }, b: { owner: "pallets", repo: "flask" } };
		let release!: (response: JobResponse) => void;
		const server = backend({}, (request) => (request.a === "pallets/flask" ? ({ then: (resolve: (r: JobResponse) => void) => (release = resolve) } as unknown as JobResponse) : { runId: "run_2" }));
		const hono = { ...flask("en"), repo: { ...flask("en").repo, owner: "honojs", name: "hono", fullName: "honojs/hono" } };
		server.script("run_2", duelEvents("run_2", { runStatus: "done", duel: duelResult("run_2", hono, flask("en")) }));
		server.script("run_1", duelEvents("run_1", { runStatus: "done", duel: duelResult("run_1", flask("en"), escapeStringRegexp()) }));
		const duel = open(server);
		await until(duel, () => release !== undefined);
		duel.setTarget(other, "en");
		expect(server.signals[0].aborted).toBe(true);
		const state = await until(duel, (s) => s.phase === "done");
		release({ runId: "run_1" });
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(duel.getSnapshot()).toBe(state);
		expect(state.a?.repo.fullName).toBe("honojs/hono");
	});

	it("refuses a repository against itself without a request", () => {
		const server = backend(warm());
		const duel = open(server, { a: { owner: "pallets", repo: "flask" }, b: { owner: "Pallets", repo: "FLASK" } });
		expect(duel.getSnapshot()).toMatchObject({ phase: "failed", error: "invalid_input" });
		expect(server.duels).toEqual([]);
		expect(server.client.getAnalysis).not.toHaveBeenCalled();
	});

	it("stops on dispose and starts over on the next setTarget, as StrictMode remounts do", async () => {
		const server = backend(warm());
		server.script("run_1", duelEvents("run_1", { runStatus: "done", duel: duelResult("run_1", flask("en"), escapeStringRegexp()) }), 1);
		const duel = open(server);
		await until(duel, (s) => s.phase === "running");
		duel.dispose();
		expect(server.signals[0].aborted).toBe(true);
		const calls = (server.client.getEvents as ReturnType<typeof vi.fn>).mock.calls.length;
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect((server.client.getEvents as ReturnType<typeof vi.fn>).mock.calls.length).toBe(calls);
		duel.setTarget(PAIR, "en");
		server.release("run_1", 99);
		expect(await until(duel, (s) => s.phase === "done")).toMatchObject({ runId: "run_1" });
		expect(server.duels).toHaveLength(2);
		duel.setTarget(null, "en");
		expect(duel.getSnapshot()).toMatchObject({ phase: "idle", pair: null, a: null });
	});
});
