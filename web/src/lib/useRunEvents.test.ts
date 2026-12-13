import { describe, expect, it, vi } from "vitest";
import type { EventsResult } from "./api";
import type { StageEvent } from "./contract.gen";
import { eventFixture } from "./testFixtures";
import { mergeEvents, pollRunEvents } from "./useRunEvents";

const events = eventFixture("cold-start.en");
const until = async (check: () => boolean) => {
	for (let i = 0; i < 200 && !check(); i += 1) await new Promise((resolve) => setTimeout(resolve, 2));
	expect(check()).toBe(true);
};

describe("mergeEvents", () => {
	it("sorts by seq and keeps one event per seq", () => {
		const [e0, e1, e2, e3] = events;
		expect(mergeEvents([e2, e0], [e3, e1, e2, e0]).map((event) => event.seq)).toEqual([0, 1, 2, 3]);
	});
});

describe("pollRunEvents", () => {
	it("asks for after=<last seq>, survives out-of-order and repeated pages, and stops at done", async () => {
		const pages: StageEvent[][] = [[events[2], events[0], events[1]], [events[1], events[3], events[2]], [events[5], events[4], events[7], events[6]]];
		const afters: number[] = [];
		const fetchPage = vi.fn(async (_runId: string, after: number): Promise<EventsResult> => {
			afters.push(after);
			const page = pages[afters.length - 1] ?? [];
			return { ok: true, page: { events: page, done: afters.length >= 3 } };
		});
		const updates: number[][] = [];
		pollRunEvents({ runId: "run_1", fetchPage, onUpdate: (merged) => updates.push(merged.map((event) => event.seq)), onError: vi.fn(), intervalMs: 1 });
		await until(() => updates.length === 3);
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(afters).toEqual([-1, 2, 3]);
		expect(updates).toEqual([[0, 1, 2], [0, 1, 2, 3], [0, 1, 2, 3, 4, 5, 6, 7]]);
		expect(fetchPage).toHaveBeenCalledTimes(3);
	});

	it("waits 500 ms between polls by default", async () => {
		vi.useFakeTimers();
		try {
			const fetchPage = vi.fn(async (): Promise<EventsResult> => ({ ok: true, page: { events: [], done: false } }));
			const stop = pollRunEvents({ runId: "run_1", fetchPage, onUpdate: vi.fn(), onError: vi.fn() });
			await vi.advanceTimersByTimeAsync(0);
			expect(fetchPage).toHaveBeenCalledTimes(1);
			await vi.advanceTimersByTimeAsync(499);
			expect(fetchPage).toHaveBeenCalledTimes(1);
			await vi.advanceTimersByTimeAsync(1);
			expect(fetchPage).toHaveBeenCalledTimes(2);
			stop();
			await vi.advanceTimersByTimeAsync(2000);
			expect(fetchPage).toHaveBeenCalledTimes(2);
		} finally {
			vi.useRealTimers();
		}
	});

	it("stopping aborts the request in flight and never reports it", async () => {
		let signal: AbortSignal | null = null;
		const fetchPage = vi.fn((_runId: string, _after: number, abortSignal: AbortSignal) => {
			signal = abortSignal;
			return new Promise<EventsResult>((_, reject) => abortSignal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
		});
		const onUpdate = vi.fn();
		const onError = vi.fn();
		const stop = pollRunEvents({ runId: "run_1", fetchPage, onUpdate, onError, intervalMs: 1 });
		stop();
		await new Promise((resolve) => setTimeout(resolve, 10));
		expect(signal!.aborted).toBe(true);
		expect(onUpdate).not.toHaveBeenCalled();
		expect(onError).not.toHaveBeenCalled();
		expect(fetchPage).toHaveBeenCalledTimes(1);
	});

	it("gives up on an unknown run at once and on a dead bridge after repeated failures", async () => {
		const gone = vi.fn();
		pollRunEvents({ runId: "run_1", fetchPage: async () => ({ ok: false, status: 404 }), onUpdate: vi.fn(), onError: gone, intervalMs: 1 });
		await until(() => gone.mock.calls.length === 1);
		const down = vi.fn();
		const fetchPage = vi.fn(async (): Promise<EventsResult> => ({ ok: false, status: 503 }));
		pollRunEvents({ runId: "run_1", fetchPage, onUpdate: vi.fn(), onError: down, intervalMs: 1, maxFailures: 3 });
		await until(() => down.mock.calls.length === 1);
		expect([gone.mock.calls[0][0], down.mock.calls[0][0], fetchPage.mock.calls.length]).toEqual(["backend_unavailable", "backend_unavailable", 3]);
	});
});
