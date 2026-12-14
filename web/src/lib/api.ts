import type { Analysis, AskApiRequest, DuelApiRequest, EventsResponse, JobResponse, RunRequest, RunResponse } from "./contract.gen";
import type { ErrorCode } from "./errors";
import type { Lang } from "./i18n";

/** What the dev console shows for every call (PRD 8.8): status, method, URL, parameters, request headers, response body. */
export interface ApiLogEntry {
	statusCode: number;
	method: "GET" | "POST";
	url: string;
	params: Record<string, unknown> | null;
	headers: Record<string, string>;
	response: unknown;
}

export interface ApiOptions {
	fetch?: typeof fetch;
	/** Development builds log by default; production builds never do, whatever is passed here. */
	dev?: boolean;
	log?: (entry: ApiLogEntry) => void;
}

export type EventsResult = { ok: true; page: EventsResponse } | { ok: false; status: number };

const UNAVAILABLE: RunResponse = { error: "backend_unavailable" satisfies ErrorCode };

function isAbort(error: unknown): boolean {
	return error instanceof DOMException && error.name === "AbortError";
}

export function createApi(options: ApiOptions = {}) {
	const send = options.fetch ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
	// Vite replaces import.meta.env.DEV with `false` in production, so the logger is dropped from the bundle entirely.
	const dev = import.meta.env.DEV && (options.dev ?? true);
	const log = options.log ?? ((entry: ApiLogEntry) => console.log("[api]", entry));

	async function call(method: ApiLogEntry["method"], url: string, params: Record<string, unknown> | null, signal?: AbortSignal) {
		const headers: Record<string, string> = method === "POST" ? { Accept: "application/json", "Content-Type": "application/json" } : { Accept: "application/json" };
		let status = 0;
		let body: unknown = null;
		try {
			const response = await send(url, { method, headers, body: method === "POST" ? JSON.stringify(params) : undefined, signal });
			status = response.status;
			const text = await response.text();
			try {
				body = text ? JSON.parse(text) : null;
			} catch {
				body = text;
			}
		} catch (error) {
			if (isAbort(error)) throw error;
			body = { networkError: String(error) };
		}
		if (dev) log({ statusCode: status, method, url, params, headers, response: body });
		return { status, body };
	}

	return {
		/** KV read (PRD 5.4). Anything but a 200 with an Analysis is a miss, and the caller falls back to POST /api/runs. */
		async getAnalysis(owner: string, repo: string, lang: Lang, signal?: AbortSignal): Promise<Analysis | null> {
			const query = new URLSearchParams({ lang });
			const { status, body } = await call("GET", `/api/analysis/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}?${query}`, { lang }, signal);
			return status === 200 && typeof body === "object" && body !== null && "runId" in body ? (body as Analysis) : null;
		},

		async postRun(request: RunRequest, signal?: AbortSignal): Promise<RunResponse> {
			const { body } = await call("POST", "/api/runs", { ...request }, signal);
			const keys = ["analysis", "runId", "error"];
			return typeof body === "object" && body !== null && keys.some((key) => (body as Record<string, unknown>)[key]) ? (body as RunResponse) : UNAVAILABLE;
		},

		/** PRD V2-01: `{ runId }` at once; the answer then streams through `getEvents` as `message` chunks. */
		async postAsk(request: AskApiRequest, signal?: AbortSignal): Promise<JobResponse> {
			const { body } = await call("POST", "/api/ask", { ...request }, signal);
			const keys = ["runId", "error"];
			return typeof body === "object" && body !== null && keys.some((key) => (body as Record<string, unknown>)[key]) ? (body as JobResponse) : UNAVAILABLE;
		},

		/** PRD V3-01: `{ runId }` at once; both sides' progress and the `DuelResult` then come through `getEvents`. */
		async postDuel(request: DuelApiRequest, signal?: AbortSignal): Promise<JobResponse> {
			const { body } = await call("POST", "/api/duel", { ...request }, signal);
			const keys = ["runId", "error"];
			return typeof body === "object" && body !== null && keys.some((key) => (body as Record<string, unknown>)[key]) ? (body as JobResponse) : UNAVAILABLE;
		},

		async getEvents(runId: string, after: number, signal?: AbortSignal): Promise<EventsResult> {
			const query = new URLSearchParams({ after: String(after) });
			const { status, body } = await call("GET", `/api/runs/${encodeURIComponent(runId)}/events?${query}`, { after }, signal);
			const ok = status === 200 && typeof body === "object" && body !== null && Array.isArray((body as EventsResponse).events);
			return ok ? { ok: true, page: body as EventsResponse } : { ok: false, status };
		},
	};
}

export type Api = ReturnType<typeof createApi>;
export const api: Api = createApi();
