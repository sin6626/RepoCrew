import { acceptsBody } from "./request";

export interface Env {
	BRIDGE_URL: string;
	BRIDGE_SECRET: string;
	REPOCREW_KV: KVNamespace;
}

const BRIDGE_TIMEOUT_MS = 5_000;

export function unavailable(): Response {
	return Response.json({ error: "backend_unavailable" }, { status: 503 });
}

// The only path to the Coordinator. No answer within 5 seconds, a refused secret or a 5xx all read as backend_unavailable.
export async function forward(env: Env, request: Request, path: string): Promise<Response> {
	if (!acceptsBody(request.method, request.headers.get("Content-Type"))) return Response.json({ error: "invalid_input" }, { status: 415 });
	const headers = new Headers({ "X-Bridge-Secret": env.BRIDGE_SECRET ?? "", "Content-Type": "application/json" });
	const clientIp = request.headers.get("CF-Connecting-IP");
	if (clientIp) {
		headers.set("CF-Connecting-IP", clientIp);
		// Cloudflare may rewrite CF-Connecting-IP on a cross-zone subrequest to one fixed address, which would put every
		// visitor in the same rate-limit bucket. This header is ours, so it arrives as sent.
		headers.set("X-Client-IP", clientIp);
	}
	try {
		const response = await fetch(new URL(path, env.BRIDGE_URL), {
			method: request.method,
			headers,
			body: request.method === "POST" ? await request.text() : undefined,
			signal: AbortSignal.timeout(BRIDGE_TIMEOUT_MS),
		});
		const body = await response.text();
		if (response.status === 401 || response.status >= 500) return unavailable();
		return new Response(body, { status: response.status, headers: { "Content-Type": "application/json" } });
	} catch {
		return unavailable();
	}
}
