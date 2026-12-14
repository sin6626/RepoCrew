import type { Env } from "../../_lib/bridge";
import { escapeAttribute, findAnalysis, ogLang, ogTags, ogText, rewritable } from "../../_lib/og";

const OWNER = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/;
const REPO = /^[A-Za-z0-9._-]{1,100}$/;
const SHA = /^[0-9a-f]{40}$/;

// PRD V2-02: the SPA serves every /tour page from one index.html, so link previews would all look the same. This rewrites
// the title and the Open Graph and Twitter tags per repository and language. KV only: no Coordinator, no GitHub.
export const onRequestGet: PagesFunction<Env, "owner" | "repo"> = async ({ env, params, request, next }) => {
	const page = await next();
	if (!rewritable(page.status, page.headers.get("Content-Type"))) return page;
	const url = new URL(request.url);
	const owner = String(params.owner);
	const repo = String(params.repo);
	const valid = OWNER.test(owner) && REPO.test(repo);
	const lang = ogLang(url.searchParams.get("lang"), request.headers.get("Accept-Language"));
	const sha = url.searchParams.get("sha")?.toLowerCase() ?? null;
	const analysis = valid ? await findAnalysis((key) => env.REPOCREW_KV.get(key), owner, repo, lang, sha && SHA.test(sha) ? sha : null) : null;
	if (analysis === undefined) return page;
	const text = valid ? ogText(analysis, owner, repo, lang) : ogText(null, "RepoCrew", "tour", lang);
	const tags = ogTags(text);

	// Existing copies of these tags are dropped and one escaped set is appended before </head>: never two copies, and
	// every value goes through the same escaping (HTMLRewriter's setAttribute leaves < and > as they are).
	let rewriter = new HTMLRewriter().on("title", {
		element(title) {
			title.setInnerContent(text.title);
		},
	});
	for (const tag of tags) rewriter = rewriter.on(`meta[${tag.attribute}="${tag.key}"]`, { element: (meta) => void meta.remove() });
	rewriter = rewriter.on("head", {
		element(head) {
			head.onEndTag((end) => {
				end.before(tags.map((tag) => `<meta ${tag.attribute}="${tag.key}" content="${escapeAttribute(tag.content)}" />`).join(""), { html: true });
			});
		},
	});
	return rewriter.transform(page);
};
