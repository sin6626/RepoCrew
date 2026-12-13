import { useSyncExternalStore } from "react";
import { LOCATION_EVENT, matchLang, type Lang } from "./i18n";
import { isRepoTarget } from "./repoInput";

export type Route =
	| { name: "home"; lang: Lang | null }
	| { name: "tour"; owner: string; repo: string; lang: Lang | null; sha: string | null }
	| { name: "not_found"; lang: Lang | null };

const TOUR = /^\/tour\/([^/]+)\/([^/]+)\/?$/;
const SHA = /^[0-9a-f]{40}$/i;

function decode(segment: string): string | null {
	try {
		return decodeURIComponent(segment);
	} catch {
		return null;
	}
}

/** Matches `/` and `/tour/:owner/:repo`; `lang` is normalized by PRD 7.1 prefixes and `sha` must be a full commit. */
export function parseRoute(pathname: string, search: string): Route {
	const params = new URLSearchParams(search);
	const lang = matchLang(params.get("lang"));
	if (pathname === "/" || pathname === "") return { name: "home", lang };
	const match = TOUR.exec(pathname);
	const owner = match && decode(match[1]);
	const repo = match && decode(match[2]);
	if (!owner || !repo || !isRepoTarget(owner, repo)) return { name: "not_found", lang };
	const sha = params.get("sha");
	return { name: "tour", owner: owner.toLowerCase(), repo: repo.toLowerCase(), lang, sha: sha && SHA.test(sha) ? sha.toLowerCase() : null };
}

export function tourHref(owner: string, repo: string, query: { lang?: Lang | null; sha?: string | null } = {}): string {
	const params = new URLSearchParams();
	if (query.lang) params.set("lang", query.lang);
	if (query.sha) params.set("sha", query.sha);
	const search = params.toString();
	return `/tour/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}${search ? `?${search}` : ""}`;
}

export function homeHref(lang?: Lang | null): string {
	return lang ? `/?lang=${lang}` : "/";
}

export function navigate(href: string, win: Pick<Window, "history" | "dispatchEvent"> = window): void {
	win.history.pushState(null, "", href);
	win.dispatchEvent(new Event(LOCATION_EVENT));
}

export function subscribeRoute(listener: () => void): () => void {
	window.addEventListener("popstate", listener);
	window.addEventListener(LOCATION_EVENT, listener);
	return () => {
		window.removeEventListener("popstate", listener);
		window.removeEventListener(LOCATION_EVENT, listener);
	};
}

let cached: { key: string; route: Route } | null = null;

export function currentRoute(): Route {
	const key = `${window.location.pathname}${window.location.search}`;
	if (cached?.key !== key) cached = { key, route: parseRoute(window.location.pathname, window.location.search) };
	return cached.route;
}

export function useRoute(): Route {
	return useSyncExternalStore(subscribeRoute, currentRoute, currentRoute);
}
