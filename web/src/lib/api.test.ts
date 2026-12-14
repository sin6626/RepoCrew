import { afterEach, describe, expect, it, vi } from "vitest";
import { type ApiLogEntry, createApi } from "./api";
import { flask } from "./testFixtures";

function respond(status: number, body: unknown) {
	return vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
}

afterEach(() => vi.unstubAllEnvs());

describe("api (PRD 5.4)", () => {
	it("reads /api/analysis and treats anything but a 200 Analysis as a miss", async () => {
		const analysis = flask("en");
		const hit = respond(200, analysis);
		expect(await createApi({ fetch: hit, dev: false }).getAnalysis("pallets", "flask", "en")).toEqual(analysis);
		expect(hit.mock.calls[0][0]).toBe("/api/analysis/pallets/flask?lang=en");
		expect(await createApi({ fetch: respond(404, null), dev: false }).getAnalysis("pallets", "flask", "en")).toBeNull();
		expect(await createApi({ fetch: respond(503, { error: "backend_unavailable" }), dev: false }).getAnalysis("pallets", "flask", "en")).toBeNull();
	});

	it("posts runs and turns transport failures into backend_unavailable", async () => {
		const accepted = respond(200, { analysis: null, runId: "run_1", stale: null, error: null, retryAfterSec: null });
		expect(await createApi({ fetch: accepted, dev: false }).postRun({ repo: "pallets/flask", lang: "en", force: true })).toMatchObject({ runId: "run_1" });
		const init = accepted.mock.calls[0][1]!;
		expect([accepted.mock.calls[0][0], init.method, JSON.parse(String(init.body))]).toEqual(["/api/runs", "POST", { repo: "pallets/flask", lang: "en", force: true }]);
		const refused = vi.fn(async () => {
			throw new TypeError("Failed to fetch");
		});
		expect(await createApi({ fetch: refused, dev: false }).postRun({ repo: "pallets/flask", lang: "en" })).toEqual({ error: "backend_unavailable" });
		expect(await createApi({ fetch: respond(502, "<html>"), dev: false }).postRun({ repo: "pallets/flask", lang: "en" })).toEqual({ error: "backend_unavailable" });
	});

	it("polls events with after=", async () => {
		const page = respond(200, { events: [], done: false });
		expect(await createApi({ fetch: page, dev: false }).getEvents("run 1", 4)).toEqual({ ok: true, page: { events: [], done: false } });
		expect(page.mock.calls[0][0]).toBe("/api/runs/run%201/events?after=4");
		expect(await createApi({ fetch: respond(404, null), dev: false }).getEvents("run_1", 4)).toEqual({ ok: false, status: 404 });
	});

	it("lets an abort through instead of reporting it", async () => {
		const aborted = vi.fn(async () => {
			throw new DOMException("aborted", "AbortError");
		});
		await expect(createApi({ fetch: aborted, dev: false }).postRun({ repo: "a/b", lang: "en" })).rejects.toThrow("aborted");
	});
});

describe("dev logging (PRD 8.8)", () => {
	it("prints status, method, URL, params, headers and response for every call in development", async () => {
		const log = vi.fn<(entry: ApiLogEntry) => void>();
		const client = createApi({ fetch: respond(200, { runId: "run_1" }), dev: true, log });
		await client.postRun({ repo: "pallets/flask", lang: "zh", sha: "a".repeat(40) });
		expect(log).toHaveBeenCalledWith({
			statusCode: 200,
			method: "POST",
			url: "/api/runs",
			params: { repo: "pallets/flask", lang: "zh", sha: "a".repeat(40) },
			headers: { Accept: "application/json", "Content-Type": "application/json" },
			response: { runId: "run_1" },
		});
		await createApi({ fetch: respond(200, { events: [], done: true }), dev: true, log }).getEvents("run_1", 3);
		expect(log.mock.lastCall![0]).toMatchObject({ statusCode: 200, method: "GET", url: "/api/runs/run_1/events?after=3", params: { after: 3 }, headers: { Accept: "application/json" } });
	});

	it("posts follow-up questions to /api/ask and logs them like every other call", async () => {
		const log = vi.fn<(entry: ApiLogEntry) => void>();
		const question = { repo: "pallets/flask", sha: "a".repeat(40), lang: "zh" as const, agent: "scout" as const, nodeId: "app", question: "Where?", history: [] };
		const client = createApi({ fetch: respond(200, { runId: "run_ask" }), dev: true, log });
		expect(await client.postAsk(question)).toMatchObject({ runId: "run_ask" });
		expect(log).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 200, method: "POST", url: "/api/ask", params: question }));
		expect(await createApi({ fetch: respond(503, { error: "backend_unavailable" }), dev: false }).postAsk(question)).toEqual({ error: "backend_unavailable" });
		expect(await createApi({ fetch: respond(502, "<html>"), dev: false }).postAsk(question)).toEqual({ error: "backend_unavailable" });
	});

	it("posts duels to /api/duel and logs them like every other call", async () => {
		const log = vi.fn<(entry: ApiLogEntry) => void>();
		const pair = { a: "pallets/flask", b: "honojs/hono", lang: "ja" as const };
		const accepted = respond(200, { runId: "run_duel", error: null, retryAfterSec: null });
		expect(await createApi({ fetch: accepted, dev: true, log }).postDuel(pair)).toMatchObject({ runId: "run_duel" });
		const init = accepted.mock.calls[0][1]!;
		expect([accepted.mock.calls[0][0], init.method, JSON.parse(String(init.body))]).toEqual(["/api/duel", "POST", pair]);
		expect(log).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 200, method: "POST", url: "/api/duel", params: pair, headers: { Accept: "application/json", "Content-Type": "application/json" } }));
		expect(await createApi({ fetch: respond(200, { runId: null, error: "invalid_input", retryAfterSec: null }), dev: false }).postDuel(pair)).toMatchObject({ error: "invalid_input" });
		expect(await createApi({ fetch: respond(502, "<html>"), dev: false }).postDuel(pair)).toEqual({ error: "backend_unavailable" });
	});

	it("stays silent in production builds", async () => {
		vi.stubEnv("DEV", false);
		const log = vi.fn();
		const quiet = createApi({ fetch: respond(200, { runId: "run_1" }), log });
		await quiet.postRun({ repo: "pallets/flask", lang: "en" });
		await quiet.getAnalysis("pallets", "flask", "en");
		await createApi({ fetch: respond(200, { runId: "run_ask" }), log }).postAsk({ repo: "pallets/flask", sha: "a".repeat(40), lang: "en", agent: "architect", question: "Why?", history: [] });
		await createApi({ fetch: respond(200, { runId: "run_duel" }), log }).postDuel({ a: "pallets/flask", b: "honojs/hono", lang: "en" });
		expect(log).not.toHaveBeenCalled();
	});
});
