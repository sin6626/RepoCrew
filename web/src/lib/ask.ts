import { useEffect, useMemo, useSyncExternalStore } from "react";
import { api as defaultApi, type Api } from "./api";
import type { AskAnswer, AskTurn, Excerpt, StageEvent, StageRecord } from "./contract.gen";
import type { ErrorCode } from "./errors";
import type { Lang } from "./i18n";
import type { RepoTarget } from "./repoInput";
import { pollRunEvents, type PollOptions } from "./useRunEvents";

/** PRD V2-01: the last 6 questions and answers of this tab go along as context. */
export const ASK_HISTORY_TURNS = 6;

export type AskAgent = StageRecord["stage"];

export interface AskExchange {
	runId: string;
	agent: AskAgent;
	nodeId: string | null;
	question: string;
	/** Text, citations (checked against V1 and V2), the files Scout read for it, model and provider. */
	answer: AskAnswer;
}

export interface PendingAsk {
	agent: AskAgent;
	nodeId: string | null;
	question: string;
	runId: string | null;
	/** The answer as it streams in; replaced by the checked `answer` once the run finishes. */
	streamingText: string;
}

export interface AskState {
	key: string | null;
	history: AskExchange[];
	pending: PendingAsk | null;
	error: ErrorCode | null;
	retryAfterSec: number | null;
}

export const IDLE_ASK: AskState = { key: null, history: [], pending: null, error: null, retryAfterSec: null };

export function askKey(target: RepoTarget, sha: string): string {
	return `${target.owner}/${target.repo}@${sha}`.toLowerCase();
}

/** What the next question sends as `history`: the last 6 exchanges as question and answer text. */
export function historyTurns(history: readonly AskExchange[]): AskTurn[] {
	return history.slice(-ASK_HISTORY_TURNS).map((exchange) => ({ q: exchange.question, a: exchange.answer.text }));
}

/** The answer so far: every `message` chunk of the answering agent, in `seq` order. */
export function streamingText(events: readonly StageEvent[], agent: AskAgent): string {
	return events
		.filter((event) => event.stage === agent && event.status === "message" && event.line)
		.map((event) => event.line)
		.join("");
}

/** For the code preview: the analysis excerpts plus what Scout read for answers, one per path and line range. */
export function mergeExcerpts(base: readonly Excerpt[], extra: readonly Excerpt[]): Excerpt[] {
	const seen = new Set<string>();
	return [...base, ...extra].filter((excerpt) => {
		const key = `${excerpt.path}:${excerpt.startLine}-${excerpt.endLine}`;
		return seen.has(key) ? false : (seen.add(key), true);
	});
}

/** One tab's conversations, one per repository commit; a module-level instance lives as long as the tab. */
export class AskHistory {
	private readonly byKey = new Map<string, AskExchange[]>();

	get(key: string): AskExchange[] {
		return this.byKey.get(key) ?? [];
	}

	add(key: string, exchange: AskExchange): AskExchange[] {
		const kept = [...this.get(key), exchange].slice(-ASK_HISTORY_TURNS);
		this.byKey.set(key, kept);
		return kept;
	}
}

export const tabHistory = new AskHistory();

export interface AskInput {
	question: string;
	/** Node questions default to Architect (PRD V2-01). */
	agent?: AskAgent;
	nodeId?: string | null;
}

/**
 * Asks one follow-up at a time about the commit on screen. Each question carries a generation number and its own abort
 * signal, so a late answer for an earlier question, repository or commit never lands in the current conversation.
 */
export class AskController {
	private state: AskState = IDLE_ASK;
	private readonly listeners = new Set<() => void>();
	private generation = 0;
	private abort: AbortController | null = null;
	private stopPolling: (() => void) | null = null;
	private target: RepoTarget | null = null;
	private sha: string | null = null;
	private lang: Lang = "en";

	constructor(
		private readonly client: Api,
		private readonly history: AskHistory = tabHistory,
		private readonly poll: Pick<PollOptions, "intervalMs" | "timers"> = {},
	) {}

	subscribe = (listener: () => void): (() => void) => {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	};

	getSnapshot = (): AskState => this.state;

	/** Another repository or commit gets its own conversation; a language switch keeps it and only changes new answers. */
	setTarget = (target: RepoTarget | null, sha: string | null, lang: Lang): void => {
		this.lang = lang;
		const key = target && sha ? askKey(target, sha) : null;
		if (key === this.state.key) return;
		this.stop();
		this.target = target;
		this.sha = sha;
		this.set({ ...IDLE_ASK, key, history: key ? this.history.get(key) : [] });
	};

	ask = ({ question, agent = "architect", nodeId = null }: AskInput): void => {
		const text = question.trim();
		const { target, sha, state } = this;
		if (!target || !sha || !state.key || !text) return;
		void this.send(target, sha, state.key, text, agent, nodeId);
	};

	/** Drops the question in flight; the conversation so far stays. */
	cancel = (): void => {
		this.stop();
		if (this.state.pending) this.set({ ...this.state, pending: null });
	};

	// Unmounting (and StrictMode's extra unmount) must not leave a question pending that nothing will ever answer.
	dispose = (): void => this.cancel();

	private set(next: AskState): void {
		this.state = next;
		this.listeners.forEach((listener) => listener());
	}

	private stop(): void {
		this.generation += 1;
		this.abort?.abort();
		this.stopPolling?.();
		this.abort = null;
		this.stopPolling = null;
	}

	private async send(target: RepoTarget, sha: string, key: string, question: string, agent: AskAgent, nodeId: string | null): Promise<void> {
		this.stop();
		const generation = this.generation;
		const abort = (this.abort = new AbortController());
		const pending: PendingAsk = { agent, nodeId, question, runId: null, streamingText: "" };
		this.set({ ...this.state, pending, error: null, retryAfterSec: null });
		let response;
		try {
			response = await this.client.postAsk(
				{ repo: `${target.owner}/${target.repo}`, sha, lang: this.lang, agent, nodeId, question, history: historyTurns(this.state.history) },
				abort.signal,
			);
		} catch (error) {
			if (abort.signal.aborted) return;
			throw error;
		}
		if (generation !== this.generation) return;
		const runId = response.runId;
		if (!runId) {
			// A refusal (rate limit, invalid input, backend down) keeps every earlier answer on screen.
			this.set({ ...this.state, pending: null, error: response.error ?? "backend_unavailable", retryAfterSec: response.retryAfterSec ?? null });
			return;
		}
		this.set({ ...this.state, pending: { ...pending, runId } });
		const fail = (error: ErrorCode) => this.set({ ...this.state, pending: null, error, retryAfterSec: null });
		this.stopPolling = pollRunEvents({
			...this.poll,
			runId,
			fetchPage: (id, after, signal) => this.client.getEvents(id, after, signal),
			onUpdate: (events) => {
				if (generation !== this.generation) return;
				const last = events[events.length - 1];
				if (last?.stage === "run" && last.status === "done" && last.answer) {
					const history = this.history.add(key, { runId, agent, nodeId, question, answer: last.answer });
					return this.set({ ...this.state, history, pending: null });
				}
				if (last?.stage === "run" && last.status === "failed") return fail(last.error ?? "agent_timeout");
				this.set({ ...this.state, pending: { ...pending, runId, streamingText: streamingText(events, agent) } });
			},
			onError: (error) => {
				if (generation === this.generation) fail(error);
			},
		});
	}
}

export interface Ask extends AskState {
	ask: (input: AskInput) => void;
	cancel: () => void;
}

/** `useAsk({ owner, repo }, sha, lang)`: follow-up questions about the commit on screen, with this tab's last 6 turns. */
export function useAsk(target: RepoTarget | null, sha: string | null, lang: Lang, client: Api = defaultApi): Ask {
	const controller = useMemo(() => new AskController(client), [client]);
	useEffect(() => controller.dispose, [controller]);
	const owner = target?.owner ?? null;
	const repo = target?.repo ?? null;
	// owner and repo stand in for `target`, so a new object for the same repository keeps the conversation.
	useEffect(() => controller.setTarget(owner && repo ? { owner, repo } : null, sha, lang), [controller, owner, repo, sha, lang]);
	const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
	return useMemo(() => ({ ...state, ask: controller.ask, cancel: controller.cancel }), [state, controller]);
}
