import { useEffect, useMemo, useSyncExternalStore } from "react";
import { AGENT_ADDRESSES } from "./agents";
import { api as defaultApi, type Api } from "./api";
import type { Analysis, ArchitectureMap, AuditReport, RunRequest, RunResponse, ScoutSummary, StageEvent, StageRecord } from "./contract.gen";
import type { ErrorCode } from "./errors";
import type { Lang } from "./i18n";
import type { RepoTarget } from "./repoInput";
import { pollRunEvents, type PollOptions } from "./useRunEvents";

export type StageName = StageRecord["stage"];
export const STAGES: readonly StageName[] = ["scout", "architect", "auditor"];

/** PRD 5.7 states. `scouting`, `analyzing` and `localizing` only occur while a run streams events. */
export type Phase = "idle" | "resolving" | "scouting" | "analyzing" | "localizing" | "cached" | "stale" | "done" | "partial" | "failed";

export interface StageView {
	stage: StageName;
	status: "pending" | StageRecord["status"] | "started";
	agentAddress: string;
	model: string | null;
	/** This stage's own duration, once it has one. */
	durationMs: number | null;
	error: ErrorCode | null;
}

export interface Note {
	seq: number;
	stage: StageEvent["stage"];
	status: StageEvent["status"];
	line: string;
	elapsedMs: number;
}

export interface RepoRunState {
	phase: Phase;
	/** True only while showing a run this page is following. Motion and timers key off this (PRD 5.8, P7); replays never animate. */
	isLive: boolean;
	runId: string | null;
	stages: Record<StageName, StageView>;
	notes: Note[];
	/** Scout's summary (commit, coverage) from the moment Scout finishes, also when Architect later fails (PRD 5.7). */
	scout: ScoutSummary | null;
	map: ArchitectureMap | null;
	audit: AuditReport | null;
	analysis: Analysis | null;
	stale: boolean;
	error: ErrorCode | null;
	retryAfterSec: number | null;
}

function pendingStages(): Record<StageName, StageView> {
	const view = (stage: StageName): StageView => ({ stage, status: "pending", agentAddress: AGENT_ADDRESSES[stage], model: null, durationMs: null, error: null });
	return { scout: view("scout"), architect: view("architect"), auditor: view("auditor") };
}

export const IDLE: RepoRunState = {
	phase: "idle",
	isLive: false,
	runId: null,
	stages: pendingStages(),
	notes: [],
	scout: null,
	map: null,
	audit: null,
	analysis: null,
	stale: false,
	error: null,
	retryAfterSec: null,
};

export function stagesFromAnalysis(analysis: Analysis): Record<StageName, StageView> {
	const stages = pendingStages();
	for (const record of analysis.stages) {
		stages[record.stage] = {
			stage: record.stage,
			status: record.status,
			agentAddress: record.agentAddress,
			model: record.model ?? null,
			durationMs: record.durationMs,
			error: record.error ?? null,
		};
	}
	return stages;
}

/** A finished analysis read from a cache: no notes, no motion, the original StageRecords only. */
export function replayState(analysis: Analysis, stale: boolean): RepoRunState {
	return {
		...IDLE,
		phase: stale ? "stale" : "cached",
		stages: stagesFromAnalysis(analysis),
		scout: analysis.scout,
		map: analysis.map,
		audit: analysis.audit ?? null,
		analysis,
		stale,
	};
}

/** What stays on screen while another language of the same commit loads, and if that load fails (PRD 7.5, 5.7). */
type Shown = Pick<RepoRunState, "analysis" | "scout" | "map" | "audit">;

/**
 * Applies a run's events on top of `base`. Architect's `done` hands over the map before Auditor finishes,
 * Auditor's `done` adds the audit, and the run's own terminal event brings the authoritative Analysis.
 */
export function foldEvents(base: RepoRunState, events: readonly StageEvent[]): RepoRunState {
	const state: RepoRunState = { ...base, stages: { ...base.stages }, notes: [] };
	const startedAt: Partial<Record<StageName, number>> = {};
	for (const event of events) {
		if (event.line) state.notes.push({ seq: event.seq, stage: event.stage, status: event.status, line: event.line, elapsedMs: event.elapsedMs });
		if (event.stage === "run") {
			if (event.status === "failed") {
				state.phase = "failed";
				state.error = event.error ?? "agent_timeout";
			} else if (event.status === "done" && event.analysis) {
				state.analysis = event.analysis;
				state.scout = event.analysis.scout;
				state.map = event.analysis.map;
				state.audit = event.analysis.audit ?? null;
				state.stages = stagesFromAnalysis(event.analysis);
				state.phase = event.analysis.status;
			}
			continue;
		}
		const stage = event.stage;
		const previous = state.stages[stage];
		if (event.status === "started") startedAt[stage] = event.elapsedMs;
		const finished = event.status !== "started" && event.status !== "message";
		state.stages[stage] = {
			...previous,
			agentAddress: event.agentAddress || previous.agentAddress,
			status: event.status === "message" ? previous.status : event.status,
			model: event.model ?? previous.model,
			durationMs: finished ? event.elapsedMs - (startedAt[stage] ?? event.elapsedMs) : previous.durationMs,
			error: event.error ?? previous.error,
		};
		if (event.status === "done" && stage === "scout" && event.result) state.scout = event.result as ScoutSummary;
		if (event.status === "done" && stage === "architect" && event.result) state.map = event.result as ArchitectureMap;
		if (event.status === "done" && stage === "auditor" && event.result) state.audit = event.result as AuditReport;
	}
	if (!["done", "partial", "failed"].includes(state.phase)) {
		const scout = state.stages.scout.status;
		state.phase = scout === "skipped" ? "localizing" : scout === "done" ? "analyzing" : "scouting";
	}
	return state;
}

/**
 * Everything one repository view needs, across language switches. Each request carries a generation number, and a
 * new request aborts the previous one, so a slow answer for an older language or rerun never overwrites a newer state.
 */
export class RepoRunController {
	private state: RepoRunState = IDLE;
	private readonly listeners = new Set<() => void>();
	private generation = 0;
	private abort: AbortController | null = null;
	private stopPolling: (() => void) | null = null;
	private lang: Lang = "en";

	constructor(
		private readonly client: Api,
		private readonly target: RepoTarget,
		private readonly poll: Pick<PollOptions, "intervalMs" | "timers"> = {},
	) {}

	subscribe = (listener: () => void): (() => void) => {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	};

	getSnapshot = (): RepoRunState => this.state;

	/**
	 * Shows `lang` of this repository, pinned to `sha` when given. Switching language on the same commit keeps the
	 * current result on screen until the new language arrives, and keeps it if the switch is refused or fails.
	 */
	request = (lang: Lang, sha: string | null): void => {
		this.lang = lang;
		const { analysis, scout, map, audit } = this.state;
		const sameCommit = analysis !== null && (!sha || analysis.repo.commitSha === sha);
		void this.load(sha, sameCommit ? { analysis, scout, map, audit } : null);
	};

	dispose = (): void => {
		this.generation += 1;
		this.cancel();
	};

	/** V1-08: `force: true` against the latest HEAD. The current result stays on screen until the new run is accepted. */
	rerun = (): void => {
		void this.launch({ repo: this.repoName, lang: this.lang, force: true }, () => ({ ...IDLE, isLive: true, phase: "scouting" }));
	};

	/** Only for a `partial` result: reruns the Auditor on the same commit and keeps the map on screen meanwhile. */
	retryAuditor = (): void => {
		const analysis = this.state.analysis;
		if (!analysis || analysis.status !== "partial") return;
		void this.launch({ repo: this.repoName, lang: this.lang, sha: analysis.repo.commitSha, retry: "auditor" }, () => ({
			...replayState(analysis, false),
			phase: "analyzing",
			isLive: true,
			audit: null,
			stages: { ...stagesFromAnalysis(analysis), auditor: { ...pendingStages().auditor } },
		}));
	};

	private get repoName(): string {
		return `${this.target.owner}/${this.target.repo}`;
	}

	private set(next: RepoRunState): void {
		this.state = next;
		this.listeners.forEach((listener) => listener());
	}

	private cancel(): void {
		this.abort?.abort();
		this.stopPolling?.();
		this.abort = null;
		this.stopPolling = null;
	}

	private begin(): { generation: number; signal: AbortSignal } {
		this.cancel();
		this.generation += 1;
		this.abort = new AbortController();
		return { generation: this.generation, signal: this.abort.signal };
	}

	private current(generation: number): boolean {
		return generation === this.generation;
	}

	private async load(sha: string | null, shown: Shown | null): Promise<void> {
		const { generation, signal } = this.begin();
		const base: RepoRunState = { ...IDLE, ...shown };
		this.set({ ...base, phase: "resolving" });
		try {
			const cached = await this.client.getAnalysis(this.target.owner, this.target.repo, this.lang, signal);
			if (!this.current(generation)) return;
			// A deep link with `?sha=` must show that commit, not whatever `latest:` points at now.
			if (cached && (!sha || cached.repo.commitSha === sha)) return this.set(replayState(cached, false));
			const response = await this.client.postRun({ repo: this.repoName, lang: this.lang, ...(sha ? { sha } : {}) }, signal);
			if (!this.current(generation)) return;
			// A refused language switch falls back to the language already on screen, with the reason (PRD 5.7).
			if (!response.analysis && !response.runId && shown) return this.set({ ...base, phase: "failed", error: response.error ?? "backend_unavailable", retryAfterSec: response.retryAfterSec ?? null });
			this.accept(response, generation, () => ({ ...base, isLive: true, phase: "scouting" }), shown);
		} catch (error) {
			if (!signal.aborted) throw error;
		}
	}

	private async launch(request: RunRequest, liveBase: () => RepoRunState): Promise<void> {
		const { generation, signal } = this.begin();
		this.set({ ...this.state, error: null, retryAfterSec: null });
		try {
			const response = await this.client.postRun(request, signal);
			if (this.current(generation)) this.accept(response, generation, liveBase);
		} catch (error) {
			if (!signal.aborted) throw error;
		}
	}

	private accept(response: RunResponse, generation: number, liveBase: () => RepoRunState, fallback: Shown | null = null): void {
		if (response.analysis) return this.set(replayState(response.analysis, Boolean(response.stale)));
		if (response.runId) return this.follow(response.runId, generation, liveBase(), fallback);
		const error = response.error ?? "backend_unavailable";
		const retryAfterSec = response.retryAfterSec ?? null;
		// A refused rerun or retry keeps the result on screen and only reports why (V1-08: show the wait time).
		this.set(this.state.analysis ? { ...this.state, error, retryAfterSec } : { ...IDLE, phase: "failed", error, retryAfterSec });
	}

	/** `fallback` is the other language's result: a failed localize run goes back to it whole, never half translated. */
	private follow(runId: string, generation: number, base: RepoRunState, fallback: Shown | null): void {
		const live: RepoRunState = { ...base, isLive: true, runId };
		this.set(live);
		this.stopPolling = pollRunEvents({
			...this.poll,
			runId,
			fetchPage: (id, after, signal) => this.client.getEvents(id, after, signal),
			onUpdate: (events) => {
				if (!this.current(generation)) return;
				const next = foldEvents(live, events);
				this.set(next.phase === "failed" && fallback ? { ...next, ...fallback } : next);
			},
			onError: (error) => {
				if (this.current(generation)) this.set({ ...this.state, ...fallback, phase: "failed", error });
			},
		});
	}
}

export interface RepoRun extends RepoRunState {
	rerun: () => void;
	retryAuditor: () => void;
}

const noopSubscribe = () => () => {};
const idleSnapshot = () => IDLE;
const noop = () => {};

/**
 * `useRepoRun({ owner, repo }, lang, sha?)`. One controller per repository: changing `lang` or `sha` reuses it, so the
 * current result stays on screen while another language loads. Pass the current `analysis.repo.commitSha` as `sha`.
 */
export function useRepoRun(target: RepoTarget | null, lang: Lang, sha?: string | null, client: Api = defaultApi): RepoRun {
	const repoKey = target ? `${target.owner}/${target.repo}` : "";
	// `repoKey` stands in for `target`, so a new object for the same repository keeps the controller.
	const controller = useMemo(() => (target ? new RepoRunController(client, target) : null), [repoKey, client]);
	useEffect(() => controller?.dispose, [controller]);
	useEffect(() => controller?.request(lang, sha ?? null), [controller, lang, sha]);
	const state = useSyncExternalStore(controller?.subscribe ?? noopSubscribe, controller?.getSnapshot ?? idleSnapshot, controller?.getSnapshot ?? idleSnapshot);
	return useMemo(() => ({ ...state, rerun: controller?.rerun ?? noop, retryAuditor: controller?.retryAuditor ?? noop }), [state, controller]);
}
