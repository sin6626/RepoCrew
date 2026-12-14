import { useEffect, useMemo, useSyncExternalStore } from "react";
import { api as defaultApi, type Api } from "./api";
import type { Analysis, DuelMetrics, DuelResult, DuelVerdict, JobResponse, StageEvent, StageRecord } from "./contract.gen";
import type { ErrorCode } from "./errors";
import type { Lang } from "./i18n";
import type { RepoTarget } from "./repoInput";
import type { DuelPair } from "./route";
import type { Note } from "./run";
import { pollRunEvents, type PollOptions } from "./useRunEvents";

export type { DuelPair };

/** Cycle counting stops here, as in agents/repocrew/duel.py. */
export const CYCLE_LIMIT = 1000;

/** What the metrics read from a map: ids and edge ends only, so any `ArchitectureMap` fits. */
export interface MetricsInput {
	nodes: readonly { id: string }[];
	edges: readonly { from: string; to: string }[];
}

/**
 * PRD V3-01, step for step the same as `compute_metrics` in agents/repocrew/duel.py; shared/fixtures/duel-metrics.json
 * pins both to hand-counted values. Nodes are distinct ids. Edges are distinct (from, to) pairs whose two ends are
 * nodes, so a repeated or dangling edge does not count and a self-loop does. `couplingRatio` is edges per node rounded
 * half up to 2 decimals with integer arithmetic (5/8 is 0.63), 0 without nodes. `cycleCount` counts simple directed
 * cycles (a self-loop is one, a -> b -> a is one) and stops at `CYCLE_LIMIT`.
 */
export function computeMapMetrics(map: MetricsInput): DuelMetrics {
	const nodes = [...new Set(map.nodes.map((node) => node.id))];
	const known = new Set(nodes);
	const pairs = new Map<string, [string, string]>();
	for (const edge of map.edges) {
		const key = JSON.stringify([edge.from, edge.to]);
		if (known.has(edge.from) && known.has(edge.to) && !pairs.has(key)) pairs.set(key, [edge.from, edge.to]);
	}
	const successors = new Map<string, string[]>(nodes.map((node) => [node, []]));
	const inDegree = new Map<string, number>(nodes.map((node) => [node, 0]));
	for (const [source, target] of pairs.values()) {
		successors.get(source)!.push(target);
		inDegree.set(target, inDegree.get(target)! + 1);
	}
	const nodeCount = nodes.length;
	const edgeCount = pairs.size;
	return {
		nodeCount,
		edgeCount,
		couplingRatio: nodeCount ? Math.floor((edgeCount * 200 + nodeCount) / (2 * nodeCount)) / 100 : 0,
		maxInDegree: Math.max(0, ...inDegree.values()),
		maxOutDegree: Math.max(0, ...[...successors.values()].map((targets) => targets.length)),
		cycleCount: countCycles(nodes, successors),
	};
}

/**
 * Johnson (1975), as in agents/repocrew/duel.py: every simple cycle is counted once, from its earliest node in `nodes`,
 * among the nodes from there on, so the order does not change the count. A node that cannot lead back stays blocked.
 */
export function countCycles(nodes: readonly string[], successors: ReadonlyMap<string, readonly string[]>): number {
	let count = 0;
	for (let index = 0; index < nodes.length; index += 1) {
		const start = nodes[index];
		const allowed = new Set(nodes.slice(index));
		const blocked = new Set<string>();
		const blockers = new Map<string, Set<string>>([...allowed].map((node) => [node, new Set<string>()]));

		const unblock = (node: string): void => {
			blocked.delete(node);
			const waiting = blockers.get(node)!;
			blockers.set(node, new Set());
			for (const other of waiting) if (blocked.has(other)) unblock(other);
		};

		const circuit = (node: string): boolean => {
			let closed = false;
			blocked.add(node);
			for (const next of successors.get(node)!) {
				if (count >= CYCLE_LIMIT) return closed;
				if (!allowed.has(next)) continue;
				if (next === start) {
					count += 1;
					closed = true;
				} else if (!blocked.has(next) && circuit(next)) {
					closed = true;
				}
			}
			if (closed) unblock(node);
			else for (const next of successors.get(node)!) if (allowed.has(next)) blockers.get(next)!.add(node);
			return closed;
		};

		circuit(start);
		if (count >= CYCLE_LIMIT) return CYCLE_LIMIT;
	}
	return count;
}

/** Comparisons a visitor can open without typing, all between home page presets that are kept warm. */
export const DUEL_PRESETS: readonly DuelPair[] = [
	{ a: { owner: "pallets", repo: "flask" }, b: { owner: "honojs", repo: "hono" } },
	{ a: { owner: "fetchai", repo: "uagents" }, b: { owner: "pallets", repo: "flask" } },
	{ a: { owner: "honojs", repo: "hono" }, b: { owner: "umami-software", repo: "umami" } },
];

export function swapPair(pair: DuelPair): DuelPair {
	return { a: pair.b, b: pair.a };
}

function sameTarget(x: RepoTarget, y: RepoTarget): boolean {
	return x.owner.toLowerCase() === y.owner.toLowerCase() && x.repo.toLowerCase() === y.repo.toLowerCase();
}

/** Same two repositories in the same order, ignoring case. */
export function samePair(x: DuelPair | null, y: DuelPair | null): boolean {
	return x !== null && y !== null && sameTarget(x.a, y.a) && sameTarget(x.b, y.b);
}

export function pairKey(pair: DuelPair): string {
	return `${pair.a.owner}/${pair.a.repo} vs ${pair.b.owner}/${pair.b.repo}`.toLowerCase();
}

/**
 * `loading`: asking (the previous drawings may still show). `running`: a duel run streams. `done`: verdict in.
 * `partial`: both drawings and their metrics, no verdict (`verdictError` says why). `failed`: not both drawings (`error`).
 */
export type DuelPhase = "idle" | "loading" | "running" | "done" | "partial" | "failed";

export interface RepoDuelState {
	/** The pair as shown: `a` on the left. `swap` flips it without asking again. */
	pair: DuelPair | null;
	phase: DuelPhase;
	/** True once agents work on this duel in front of the visitor. A duel answered from caches is a replay and never animates (P7). */
	isLive: boolean;
	runId: string | null;
	a: Analysis | null;
	b: Analysis | null;
	metricsA: DuelMetrics | null;
	metricsB: DuelMetrics | null;
	verdict: DuelVerdict | null;
	/** Auditor's comparison call: model, provider, duration, and its error when the verdict is missing. */
	stage: StageRecord | null;
	/** Both repositories' agents and Auditor, in `seq` order; each side's lines start with its backticked name. */
	notes: Note[];
	error: ErrorCode | null;
	verdictError: ErrorCode | null;
	retryAfterSec: number | null;
}

export const IDLE_DUEL: RepoDuelState = {
	pair: null,
	phase: "idle",
	isLive: false,
	runId: null,
	a: null,
	b: null,
	metricsA: null,
	metricsB: null,
	verdict: null,
	stage: null,
	notes: [],
	error: null,
	verdictError: null,
	retryAfterSec: null,
};

/** The same duel seen from the other side: drawings, metrics and each side's evidence change places, nothing else. */
export function flipDuel(state: RepoDuelState): RepoDuelState {
	const verdict = state.verdict && { ...state.verdict, evidenceA: state.verdict.evidenceB, evidenceB: state.verdict.evidenceA };
	return { ...state, pair: state.pair && swapPair(state.pair), a: state.b, b: state.a, metricsA: state.metricsB, metricsB: state.metricsA, verdict };
}

function notesOf(events: readonly StageEvent[]): Note[] {
	return events.flatMap((event) => (event.line ? [{ seq: event.seq, stage: event.stage, status: event.status, line: event.line, elapsedMs: event.elapsedMs }] : []));
}

/** A side analyzed or Auditor compared during this run; cached sides and a cached verdict only report `skipped`. */
function workedLive(events: readonly StageEvent[]): boolean {
	return events.some((event) => event.stage !== "run" && event.status === "started");
}

function withSides(state: RepoDuelState, a: Analysis | null, b: Analysis | null): RepoDuelState {
	return {
		...state,
		...(a && { a, metricsA: computeMapMetrics(a.map) }),
		...(b && { b, metricsB: computeMapMetrics(b.map) }),
	};
}

function fromResult(state: RepoDuelState, duel: DuelResult, events: readonly StageEvent[]): RepoDuelState {
	return {
		...state,
		phase: duel.status,
		isLive: workedLive(events),
		a: duel.repoA,
		b: duel.repoB,
		metricsA: duel.metricsA,
		metricsB: duel.metricsB,
		verdict: duel.verdict ?? null,
		stage: duel.stage ?? null,
		notes: notesOf(events),
		error: null,
		verdictError: duel.status === "partial" ? (duel.stage?.error ?? "agent_timeout") : null,
		retryAfterSec: duel.retryAfterSec ?? null,
	};
}

/**
 * One Repo Duel view. Both sides are read from KV first, so a warm preset shows its two drawings and metrics at once,
 * while `POST /api/duel` brings the verdict (and any side KV did not have). Results are kept in request order and
 * shown flipped after `swap`, so swapping never asks again. Every request carries a generation number and its own
 * abort signal: a late answer for an earlier pair or language never lands.
 */
export class DuelController {
	private raw: RepoDuelState = IDLE_DUEL;
	private snapshot: RepoDuelState = IDLE_DUEL;
	private flipped = false;
	private requested: DuelPair | null = null;
	private lang: Lang = "en";
	private generation = 0;
	private abort: AbortController | null = null;
	private stopPolling: (() => void) | null = null;
	private readonly listeners = new Set<() => void>();

	constructor(
		private readonly client: Api,
		private readonly poll: Pick<PollOptions, "intervalMs" | "timers"> = {},
	) {}

	subscribe = (listener: () => void): (() => void) => {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	};

	getSnapshot = (): RepoDuelState => this.snapshot;

	/**
	 * Shows `pair` in `lang`. The pair on screen, or its swap, in the same language only changes sides. A new language
	 * keeps both drawings and the verdict on screen until the new language arrives.
	 */
	setTarget = (pair: DuelPair | null, lang: Lang): void => {
		const shown = this.shownPair();
		if (pair === null) {
			this.stop();
			this.requested = null;
			this.flipped = false;
			this.lang = lang;
			return this.setRaw(IDLE_DUEL);
		}
		if (this.requested && lang === this.lang) {
			if (samePair(pair, this.requested)) return this.orient(false);
			if (samePair(pair, swapPair(this.requested))) return this.orient(true);
		}
		const keep = samePair(pair, shown) ? this.snapshot : shown && samePair(pair, swapPair(shown)) ? flipDuel(this.snapshot) : null;
		this.requested = pair;
		this.flipped = false;
		this.lang = lang;
		void this.load(keep);
	};

	/** Swaps left and right on screen, without a request, and returns the new pair for the URL (`duelHref`). */
	swap = (): DuelPair | null => {
		if (!this.requested) return null;
		this.orient(!this.flipped);
		return this.shownPair();
	};

	/** Asks again for the pair on screen (after `error` or `verdictError`), keeping what is shown meanwhile. */
	retry = (): void => {
		const shown = this.shownPair();
		if (!shown) return;
		const keep = this.snapshot;
		this.requested = shown;
		this.flipped = false;
		void this.load(keep);
	};

	// Unmounting, and StrictMode's extra unmount, stops everything; the next setTarget starts over.
	dispose = (): void => {
		this.stop();
		this.requested = null;
	};

	private shownPair(): DuelPair | null {
		return this.requested && (this.flipped ? swapPair(this.requested) : this.requested);
	}

	private orient(flipped: boolean): void {
		if (this.flipped === flipped) return;
		this.flipped = flipped;
		this.setRaw(this.raw);
	}

	private setRaw(next: RepoDuelState): void {
		this.raw = next;
		this.snapshot = this.flipped ? flipDuel(next) : next;
		this.listeners.forEach((listener) => listener());
	}

	private stop(): void {
		this.generation += 1;
		this.abort?.abort();
		this.stopPolling?.();
		this.abort = null;
		this.stopPolling = null;
	}

	private current(generation: number): boolean {
		return generation === this.generation;
	}

	private async load(keep: RepoDuelState | null): Promise<void> {
		this.stop();
		const generation = this.generation;
		const abort = (this.abort = new AbortController());
		const { signal } = abort;
		const pair = this.requested!;
		const lang = this.lang;
		if (sameTarget(pair.a, pair.b)) return this.setRaw({ ...IDLE_DUEL, pair, phase: "failed", error: "invalid_input" });
		const shown = keep && { a: keep.a, b: keep.b, metricsA: keep.metricsA, metricsB: keep.metricsB, verdict: keep.verdict, stage: keep.stage };
		this.setRaw({ ...IDLE_DUEL, ...shown, pair, phase: "loading" });
		const settled = { result: false };
		const kv = Promise.all([this.cached(pair.a, lang, signal), this.cached(pair.b, lang, signal)]).then(([a, b]) => {
			// A finished duel already holds both analyses; KV only fills the screen before that.
			if (this.current(generation) && !settled.result && (a || b)) this.setRaw(withSides(this.raw, a, b));
		});
		let response: JobResponse;
		try {
			response = await this.client.postDuel({ a: `${pair.a.owner}/${pair.a.repo}`, b: `${pair.b.owner}/${pair.b.repo}`, lang }, signal);
		} catch (error) {
			if (signal.aborted) return;
			throw error;
		}
		if (!this.current(generation)) return;
		if (response.runId) return this.follow(response.runId, generation, kv, settled);
		await this.fail(response.error ?? "backend_unavailable", response.retryAfterSec ?? null, generation, kv);
	}

	private async cached(target: RepoTarget, lang: Lang, signal: AbortSignal): Promise<Analysis | null> {
		try {
			return await this.client.getAnalysis(target.owner, target.repo, lang, signal);
		} catch (error) {
			if (signal.aborted) return null;
			throw error;
		}
	}

	private follow(runId: string, generation: number, kv: Promise<void>, settled: { result: boolean }): void {
		this.setRaw({ ...this.raw, phase: "running", runId });
		this.stopPolling = pollRunEvents({
			...this.poll,
			runId,
			fetchPage: (id, after, signal) => this.client.getEvents(id, after, signal),
			onUpdate: (events) => {
				if (!this.current(generation)) return;
				const end = events.find((event) => event.stage === "run" && (event.status === "done" || event.status === "failed"));
				if (end?.duel) {
					settled.result = true;
					return this.setRaw(fromResult(this.raw, end.duel, events));
				}
				this.setRaw({ ...this.raw, isLive: workedLive(events), notes: notesOf(events) });
				if (end) void this.fail(end.error ?? "agent_timeout", null, generation, kv);
			},
			onError: (error) => {
				if (this.current(generation)) void this.fail(error, null, generation, kv);
			},
		});
	}

	/** Both drawings from KV still make a duel (`partial`, offer retry); fewer cannot (`failed`). */
	private async fail(error: ErrorCode, retryAfterSec: number | null, generation: number, kv: Promise<void>): Promise<void> {
		await kv;
		if (!this.current(generation)) return;
		const state = this.raw;
		this.setRaw(
			state.a && state.b
				? { ...state, phase: "partial", verdict: null, stage: null, error: null, verdictError: error, retryAfterSec }
				: { ...state, phase: "failed", error, verdictError: null, retryAfterSec },
		);
	}
}

export interface RepoDuel extends RepoDuelState {
	/** Swaps left and right on screen without asking again; put the returned pair in the URL with `duelHref`. */
	swap: () => DuelPair | null;
	retry: () => void;
}

/** `useRepoDuel(pair, lang)`: one duel per view. The pair from the URL, or its swap, keeps the results on screen. */
export function useRepoDuel(pair: DuelPair | null, lang: Lang, client: Api = defaultApi): RepoDuel {
	const controller = useMemo(() => new DuelController(client), [client]);
	useEffect(() => controller.dispose, [controller]);
	const key = pair ? pairKey(pair) : "";
	// `key` stands in for `pair`, so a new object for the same two repositories in the same order changes nothing.
	useEffect(() => controller.setTarget(pair, lang), [controller, key, lang]);
	const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
	return useMemo(() => ({ ...state, swap: controller.swap, retry: controller.retry }), [state, controller]);
}
