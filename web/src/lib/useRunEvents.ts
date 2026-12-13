import { useEffect, useState } from "react";
import { api as defaultApi, type Api, type EventsResult } from "./api";
import type { StageEvent } from "./contract.gen";
import type { ErrorCode } from "./errors";

export const POLL_INTERVAL_MS = 500;
// Six failed polls in a row (about 3 s): the bridge or the run is gone.
export const MAX_POLL_FAILURES = 6;

/** Sorted by `seq`, one event per `seq`: polls can overlap a page boundary or arrive out of order. */
export function mergeEvents(known: readonly StageEvent[], incoming: readonly StageEvent[]): StageEvent[] {
	const bySeq = new Map<number, StageEvent>();
	for (const event of [...known, ...incoming]) if (!bySeq.has(event.seq)) bySeq.set(event.seq, event);
	return [...bySeq.values()].sort((a, b) => a.seq - b.seq);
}

export interface PollOptions {
	runId: string;
	fetchPage: (runId: string, after: number, signal: AbortSignal) => Promise<EventsResult>;
	onUpdate: (events: StageEvent[], done: boolean) => void;
	onError: (code: ErrorCode) => void;
	intervalMs?: number;
	maxFailures?: number;
	timers?: { setTimeout: (callback: () => void, ms: number) => unknown; clearTimeout: (handle: unknown) => void };
}

/** Polls `after=<last seq>` every 500 ms until `done`. The returned function stops the timer and aborts the request in flight. */
export function pollRunEvents(options: PollOptions): () => void {
	const { runId, fetchPage, onUpdate, onError, intervalMs = POLL_INTERVAL_MS, maxFailures = MAX_POLL_FAILURES } = options;
	const timers = options.timers ?? { setTimeout: (callback: () => void, ms: number) => setTimeout(callback, ms), clearTimeout: (handle: unknown) => clearTimeout(handle as number) };
	const abort = new AbortController();
	let events: StageEvent[] = [];
	let failures = 0;
	let timer: unknown = null;

	async function poll(): Promise<void> {
		timer = null;
		const after = events.length ? events[events.length - 1].seq : -1;
		let result: EventsResult;
		try {
			result = await fetchPage(runId, after, abort.signal);
		} catch (error) {
			if (abort.signal.aborted) return;
			throw error;
		}
		if (abort.signal.aborted) return;
		if (!result.ok) {
			failures += 1;
			if (result.status === 404 || failures >= maxFailures) return onError("backend_unavailable");
		} else {
			failures = 0;
			events = mergeEvents(events, result.page.events);
			onUpdate(events, result.page.done);
			if (result.page.done) return;
		}
		timer = timers.setTimeout(() => void poll(), intervalMs);
	}

	void poll();
	return () => {
		abort.abort();
		if (timer !== null) timers.clearTimeout(timer);
	};
}

export interface RunEvents {
	events: StageEvent[];
	done: boolean;
	error: ErrorCode | null;
}

const EMPTY: RunEvents = { events: [], done: false, error: null };

/** Event stream of one run. Changing `runId` or unmounting stops polling and aborts the request in flight. */
export function useRunEvents(runId: string | null, client: Api = defaultApi): RunEvents {
	const [state, setState] = useState<RunEvents & { runId: string | null }>({ ...EMPTY, runId });
	useEffect(() => {
		setState({ ...EMPTY, runId });
		if (!runId) return;
		return pollRunEvents({
			runId,
			fetchPage: (id, after, signal) => client.getEvents(id, after, signal),
			onUpdate: (events, done) => setState({ events, done, error: null, runId }),
			onError: (error) => setState((previous) => ({ ...previous, error, runId })),
		});
	}, [runId, client]);
	return state.runId === runId ? state : { ...EMPTY };
}
