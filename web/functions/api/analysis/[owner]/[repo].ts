import type { Env } from "../../../_lib/bridge";

const LANGS = new Set(["en", "zh", "ja", "ko"]);
const OWNER = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/;
const REPO = /^[A-Za-z0-9._-]{1,100}$/;

// Reads KV only, never the Coordinator: presets and shared links keep working while the Mac Mini is down (PRD 5.1).
export const onRequestGet: PagesFunction<Env, "owner" | "repo"> = async ({ env, request, params }) => {
	const owner = String(params.owner);
	const repo = String(params.repo);
	const lang = new URL(request.url).searchParams.get("lang") ?? "";
	if (!OWNER.test(owner) || !REPO.test(repo) || !LANGS.has(lang)) {
		return Response.json({ error: "invalid_input" }, { status: 400 });
	}
	const key = await env.REPOCREW_KV.get(`latest:${owner.toLowerCase()}/${repo.toLowerCase()}:${lang}`);
	const analysis = key ? await env.REPOCREW_KV.get(key) : null;
	if (!analysis) return new Response(null, { status: 404 });
	return new Response(analysis, { headers: { "Content-Type": "application/json" } });
};
