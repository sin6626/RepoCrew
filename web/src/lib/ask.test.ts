import { describe, expect, it, vi } from "vitest";
import type { Api, EventsResult } from "./api";
import { ASK_HISTORY_TURNS, AskController, AskHistory, type AskState, askKey, historyTurns, mergeExcerpts, streamingText } from "./ask";
import type { AskAnswer, AskApiRequest, JobResponse, StageEvent } from "./contract.gen";
import { flask } from "./testFixtures";

const FLASK = { owner: "pallets", repo: "flask" };
const SHA = "49943b5a94413a530761350f04e896f76e8d620e";
const OTHER = "a".repeat(40);

function answerEvents(runId: string, agent: AskAnswer["agent"], pieces: string[], answer: Partial<AskAnswer> = {}): StageEvent[] {
	const at = (seq: number, stage: StageEvent["stage"], status: StageEvent["status"], extra: Partial<StageEvent> = {}): StageEvent => ({ runId, seq, stage, status, agentAddress: `agent1q${stage}`, elapsedMs: seq * 10, ...extra });
	const text = pieces.join("");
	return [
		at(0, "run", "started"),
		at(1, agent, "started", { line: `${agent} is looking into your question.` }),
		...pieces.map((line, i) => at(2 + i, agent, "message", { line })),
		at(2 + pieces.length, agent, "done"),
		at(3 + pieces.length, "run", "done", { runStatus: "done", answer: { agent, text, citations: [{ path: "src/flask/app.py", startLine: 104, endLine: 143 }], excerpts: [], model: "asi1-mini", provider: "asi-one", ...answer } }),
	];
}

/** A fake bridge: postAsk answers from `reply`, and each run's events are released a few at a time. */
function backend(reply: (request: AskApiRequest) => JobResponse = () => ({ runId: `run_${Math.random().toString(16).slice(2, 8)}` })) {
	const asked: AskApiRequest[] = [];
	const signals: AbortSignal[] = [];
	const runs = new Map<string, { events: StageEvent[]; released: number }>();
	const client = {
		postAsk: vi.fn(async (request: AskApiRequest, signal?: AbortSignal) => {
			asked.push(request);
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
		asked,
		signals,
		script(runId: string, events: StageEvent[], released = events.length) {
			runs.set(runId, { events, released });
		},
		release(runId: string, released: number) {
			runs.get(runId)!.released = released;
		},
	};
}

async function until(controller: AskController, check: (state: AskState) => boolean): Promise<AskState> {
	for (let i = 0; i < 300 && !check(controller.getSnapshot()); i += 1) await new Promise((resolve) => setTimeout(resolve, 2));
	expect(check(controller.getSnapshot())).toBe(true);
	return controller.getSnapshot();
}

function open(server: ReturnType<typeof backend>, history = new AskHistory()) {
	const controller = new AskController(server.client, history, { intervalMs: 1 });
	controller.setTarget(FLASK, SHA, "en");
	return controller;
}

describe("AskController (PRD V2-01)", () => {
	it.each(["scout", "architect", "auditor"] as const)("streams %s's answer and files it with its checked citations", async (agent) => {
		const server = backend(() => ({ runId: "run_1" }));
		const extra = { ...flask("en").excerpts[0], path: "src/flask/helpers.py" };
		server.script("run_1", answerEvents("run_1", agent, ["Requests enter ", "through `src/flask/app.py:104-143`."], { excerpts: agent === "scout" ? [extra] : [] }), 3);
		const ask = open(server);
		ask.ask({ question: "  How does a request flow?  ", agent, nodeId: "app" });
		let state = await until(ask, (s) => s.pending?.streamingText === "Requests enter ");
		expect(state.pending).toMatchObject({ agent, nodeId: "app", question: "How does a request flow?", runId: "run_1" });
		expect(server.asked[0]).toEqual({ repo: "pallets/flask", sha: SHA, lang: "en", agent, nodeId: "app", question: "How does a request flow?", history: [] });
		server.release("run_1", 99);
		state = await until(ask, (s) => s.history.length === 1);
		expect(state.pending).toBeNull();
		const [exchange] = state.history;
		expect(exchange).toMatchObject({ runId: "run_1", agent, nodeId: "app", question: "How does a request flow?" });
		expect(exchange.answer.text).toBe("Requests enter through `src/flask/app.py:104-143`.");
		expect(exchange.answer.citations).toEqual([{ path: "src/flask/app.py", startLine: 104, endLine: 143 }]);
		expect(exchange.answer.excerpts).toEqual(agent === "scout" ? [extra] : []);
	});

	it("asks Architect by default and sends the last 6 turns as history", async () => {
		let n = 0;
		const server = backend(() => ({ runId: `run_${++n}` }));
		const ask = open(server);
		for (let i = 1; i <= 8; i += 1) {
			server.script(`run_${i}`, answerEvents(`run_${i}`, "architect", [`answer ${i}`]));
			ask.ask({ question: `question ${i}` });
			await until(ask, (s) => s.history.at(-1)?.question === `question ${i}`);
		}
		const state = ask.getSnapshot();
		expect(state.history.map((e) => e.question)).toEqual(["question 3", "question 4", "question 5", "question 6", "question 7", "question 8"]);
		expect(server.asked.every((request) => request.agent === "architect" && request.nodeId === null)).toBe(true);
		expect(server.asked[7].history).toEqual([2, 3, 4, 5, 6, 7].map((i) => ({ q: `question ${i}`, a: `answer ${i}` })));
		expect(server.asked[7].history).toHaveLength(ASK_HISTORY_TURNS);
	});

	it("keeps one conversation per repository commit in the tab", async () => {
		const history = new AskHistory();
		const server = backend(() => ({ runId: "run_1" }));
		server.script("run_1", answerEvents("run_1", "auditor", ["Risky."]));
		const ask = open(server, history);
		ask.ask({ question: "Risks?", agent: "auditor" });
		await until(ask, (s) => s.history.length === 1);
		ask.setTarget(FLASK, OTHER, "en");
		expect(ask.getSnapshot()).toMatchObject({ key: askKey(FLASK, OTHER), history: [] });
		ask.setTarget(FLASK, SHA, "zh");
		expect(ask.getSnapshot().history.map((e) => e.question)).toEqual(["Risks?"]);
		const second = new AskController(server.client, history);
		second.setTarget({ owner: "Pallets", repo: "Flask" }, SHA, "ja");
		expect(second.getSnapshot().history).toHaveLength(1);
	});

	it("a rate-limited question keeps the conversation and reports the wait", async () => {
		let limited = false;
		const server = backend(() => (limited ? { error: "client_rate_limited", retryAfterSec: 123 } : { runId: "run_1" }));
		server.script("run_1", answerEvents("run_1", "architect", ["First answer."]));
		const ask = open(server);
		ask.ask({ question: "First?" });
		await until(ask, (s) => s.history.length === 1);
		limited = true;
		ask.ask({ question: "Second?" });
		const state = await until(ask, (s) => s.error !== null);
		expect(state).toMatchObject({ error: "client_rate_limited", retryAfterSec: 123, pending: null });
		expect(state.history.map((e) => e.question)).toEqual(["First?"]);
	});

	it("a failed answer keeps the conversation and reports its code", async () => {
		const server = backend(() => ({ runId: "run_x" }));
		const [started] = answerEvents("run_x", "scout", ["x"]);
		server.script("run_x", [started, { ...started, seq: 1, status: "failed", runStatus: "failed", error: "llm_unavailable" }]);
		const ask = open(server);
		ask.ask({ question: "Where?", agent: "scout" });
		const state = await until(ask, (s) => s.error !== null);
		expect(state).toMatchObject({ error: "llm_unavailable", pending: null, history: [] });
	});

	it("switching commit or unmounting aborts the question in flight and ignores its late answer", async () => {
		let answer: (value: JobResponse) => void = () => {};
		const server = backend();
		server.client.postAsk = vi.fn((_request: AskApiRequest, signal?: AbortSignal) => {
			if (signal) server.signals.push(signal);
			return new Promise<JobResponse>((resolve) => (answer = resolve));
		});
		const ask = open(server);
		ask.ask({ question: "Slow?" });
		expect(ask.getSnapshot().pending?.question).toBe("Slow?");
		ask.setTarget(FLASK, OTHER, "en");
		expect(server.signals[0].aborted).toBe(true);
		server.script("run_late", answerEvents("run_late", "architect", ["late"]));
		answer({ runId: "run_late" });
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(ask.getSnapshot()).toMatchObject({ key: askKey(FLASK, OTHER), pending: null, history: [] });

		ask.ask({ question: "Again?" });
		ask.dispose();
		expect(server.signals[1].aborted).toBe(true);
		expect(ask.getSnapshot().pending).toBeNull();
	});

	it("ignores empty questions and questions without a commit", () => {
		const server = backend();
		const ask = open(server);
		ask.ask({ question: "   " });
		const idle = new AskController(server.client, new AskHistory());
		idle.setTarget(FLASK, null, "en");
		idle.ask({ question: "Hello?" });
		expect(server.client.postAsk).not.toHaveBeenCalled();
	});
});

describe("ask helpers", () => {
	it("builds history, joins the answering agent's chunks, and merges Scout's excerpts without duplicates", () => {
		const events = answerEvents("r", "scout", ["a", "b"]);
		expect(streamingText([...events, { ...events[2], seq: 99, stage: "architect" }], "scout")).toBe("ab");
		expect(historyTurns([])).toEqual([]);
		const exchanges = Array.from({ length: 8 }, (_, i) => ({ runId: `r${i}`, agent: "architect" as const, nodeId: null, question: `q${i}`, answer: { agent: "architect" as const, text: `a${i}`, citations: [] } }));
		expect(historyTurns(exchanges)).toEqual([2, 3, 4, 5, 6, 7].map((i) => ({ q: `q${i}`, a: `a${i}` })));
		const base = flask("en").excerpts.slice(0, 2);
		const extra = [{ ...base[0] }, { ...base[0], path: "src/flask/helpers.py" }];
		expect(mergeExcerpts(base, extra).map((e) => e.path)).toEqual([base[0].path, base[1].path, "src/flask/helpers.py"]);
	});
});
