import { type BadgeCounts, renderBadge } from "../../_lib/badge";
import type { Env } from "../../_lib/bridge";

const OWNER = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/;
const REPO = /^[A-Za-z0-9._-]{1,100}$/;
const LANGS = ["en", "zh", "ja", "ko"];

interface StoredAnalysis {
	map?: { nodes?: unknown[] };
	audit?: { findings?: unknown[] } | null;
}

// PRD V2-03: KV only. A README view never starts an analysis, never reaches the Coordinator and never calls GitHub.
export const onRequestGet: PagesFunction<Env, "owner" | "repo"> = async ({ env, params }) => {
	const owner = String(params.owner);
	const file = String(params.repo);
	if (!file.endsWith(".svg")) return new Response("Not found", { status: 404 });
	const repo = file.slice(0, -".svg".length);
	if (!OWNER.test(owner) || !REPO.test(repo)) return new Response("Bad request", { status: 400 });

	let counts: BadgeCounts | null = null;
	for (const lang of LANGS) {
		const key = await env.REPOCREW_KV.get(`latest:${owner.toLowerCase()}/${repo.toLowerCase()}:${lang}`);
		const analysis = key ? await env.REPOCREW_KV.get<StoredAnalysis>(key, "json") : null;
		if (analysis?.map?.nodes) {
			counts = { modules: analysis.map.nodes.length, findings: analysis.audit?.findings?.length ?? 0 };
			break;
		}
	}
	return new Response(renderBadge(counts), {
		headers: { "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "public, max-age=3600", "X-Content-Type-Options": "nosniff" },
	});
};
