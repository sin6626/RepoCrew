import { useSyncExternalStore } from "react";
import { LOCATION_EVENT, matchLang, type Lang } from "./i18n";
import { isRepoTarget, type RepoTarget } from "./repoInput";

/** PRD V3-01: the repository drawn on the left (`a`) and the one on the right (`b`). */
export interface DuelPair {
	a: RepoTarget;
	b: RepoTarget;
}

export type Route =
	| { name: "home"; lang: Lang | null }
	| { name: "tour"; owner: string; repo: string; lang: Lang | null; sha: string | null }
	/** `pair` is null on `/duel`, where the visitor still picks the two repositories. */
	| { name: "duel"; pair: DuelPair | null; lang: Lang | null }
	| { name: "not_found"; lang: Lang | null };

const TOUR = /^\/tour\/([^/]+)\/([^/]+)\/?$/;
const DUEL = /^\/duel\/?$/;
const DUEL_PAIR = /^\/duel\/([^/]+)\/([^/]+)\/vs\/([^/]+)\/([^/]+)\/?$/;
const SHA = /^[0-9a-f]{40}$/i;

function decode(segment: string): string | null {
	try {
		return decodeURIComponent(segment);
	} catch {
		return null;
	}
}

function target(owner: string, repo: string): RepoTarget | null {
	const decodedOwner = decode(owner);
	const decodedRepo = decode(repo);
	return decodedOwner && decodedRepo && isRepoTarget(decodedOwner, decodedRepo) ? { owner: decodedOwner.toLowerCase(), repo: decodedRepo.toLowerCase() } : null;
}

/**
 * Matches `/`, `/tour/:owner/:repo`, `/duel` and `/duel/:owner1/:repo1/vs/:owner2/:repo2`. `lang` is normalized by
 * PRD 7.1 prefixes and `sha` must be a full commit. A duel of a repository against itself still parses; the duel
 * controller refuses it with `invalid_input`, like the Coordinator does.
 */
export function parseRoute(pathname: string, search: string): Route {
	const params = new URLSearchParams(search);
	const lang = matchLang(params.get("lang"));
	if (pathname === "/" || pathname === "") return { name: "home", lang };
	if (DUEL.test(pathname)) return { name: "duel", pair: null, lang };
	const duel = DUEL_PAIR.exec(pathname);
	if (duel) {
		const a = target(duel[1], duel[2]);
		const b = target(duel[3], duel[4]);
		return a && b ? { name: "duel", pair: { a, b }, lang } : { name: "not_found", lang };
	}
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

/** `/duel/<owner1>/<repo1>/vs/<owner2>/<repo2>?lang=`, or `/duel?lang=` while no pair is chosen. */
export function duelHref(pair: DuelPair | null, lang?: Lang | null): string {
	const path = pair ? `/${encodeURIComponent(pair.a.owner)}/${encodeURIComponent(pair.a.repo)}/vs/${encodeURIComponent(pair.b.owner)}/${encodeURIComponent(pair.b.repo)}` : "";
	return `/duel${path}${lang ? `?lang=${lang}` : ""}`;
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
