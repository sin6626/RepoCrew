import { useSyncExternalStore } from "react";
import { en, type Dict } from "../i18n/en";
import { ja } from "../i18n/ja";
import { ko } from "../i18n/ko";
import { zh } from "../i18n/zh";
import type { Analysis } from "./contract.gen";

export type { Dict };
export type Lang = Analysis["lang"];

export const LANGS: readonly Lang[] = ["en", "zh", "ja", "ko"];
export const STORAGE_KEY = "repocrew.lang";
// Fired after any history change the app makes itself (pushState and replaceState do not fire popstate).
export const LOCATION_EVENT = "repocrew:location";

const DICTS: Record<Lang, Dict> = { en, zh, ja, ko };

type Leaves<T, Prefix extends string = ""> = {
	[K in keyof T & string]: T[K] extends string ? `${Prefix}${K}` : Leaves<T[K], `${Prefix}${K}.`>;
}[keyof T & string];
export type DictKey = Leaves<Dict>;

/** PRD 7.1 prefix mapping: every zh-* (zh-TW and zh-HK included) is zh; ja-*, ko-*, en-* likewise. */
export function matchLang(tag: string | null | undefined): Lang | null {
	const primary = tag?.trim().toLowerCase().split(/[-_]/)[0];
	return LANGS.find((lang) => lang === primary) ?? null;
}

export interface LangSources {
	search: string;
	stored: string | null;
	languages: readonly string[];
}

/** PRD 7.1: `?lang=`, then `localStorage['repocrew.lang']`, then `navigator.languages` in order, then `en`. */
export function detectLang({ search, stored, languages }: LangSources): Lang {
	return matchLang(new URLSearchParams(search).get("lang")) ?? matchLang(stored) ?? languages.map(matchLang).find((lang) => lang !== null) ?? "en";
}

export interface BrowserEnv {
	location: Pick<Location, "href" | "search">;
	history: Pick<History, "replaceState" | "state">;
	storage: Pick<Storage, "getItem" | "setItem"> | null;
	languages: readonly string[];
	root: { lang: string };
	dispatch: (event: Event) => boolean;
	/** Subscribes to a window event and returns the unsubscribe function. */
	listen: (type: string, handler: () => void) => () => void;
}

function browserEnv(): BrowserEnv {
	let storage: Storage | null = null;
	try {
		storage = window.localStorage;
	} catch {
		storage = null; // private mode or blocked storage: detection still works from the URL and the browser
	}
	return {
		location: window.location,
		history: window.history,
		storage,
		languages: navigator.languages?.length ? navigator.languages : [navigator.language],
		root: document.documentElement,
		dispatch: (event) => window.dispatchEvent(event),
		listen: (type, handler) => {
			window.addEventListener(type, handler);
			return () => window.removeEventListener(type, handler);
		},
	};
}

let current: Lang = "en";
const listeners = new Set<() => void>();
let stopFollowing: (() => void) | null = null;

function notify(): void {
	listeners.forEach((listener) => listener());
}

/** Mirrors `lang` (and `sha`, when given) into `<html lang>` and the URL with one replaceState: no new history entry. */
function apply(env: BrowserEnv, lang: Lang, sha?: string | null): void {
	env.root.lang = lang;
	const url = new URL(env.location.href);
	const before = url.search;
	url.searchParams.set("lang", lang);
	if (sha) url.searchParams.set("sha", sha);
	else if (sha === null) url.searchParams.delete("sha");
	if (url.search !== before) {
		env.history.replaceState(env.history.state, "", `${url.pathname}${url.search}${url.hash}`);
		env.dispatch(new Event(LOCATION_EVENT));
	}
}

/**
 * Back, forward and in-app navigation can land on a URL whose `?lang=` differs from the current language; the URL wins
 * (PRD 7.1). Following it is not a user choice, so localStorage keeps the language the user last picked.
 */
function followUrl(env: BrowserEnv): void {
	const lang = matchLang(new URL(env.location.href).searchParams.get("lang"));
	if (!lang || lang === current) return;
	current = lang;
	env.root.lang = lang;
	notify();
}

function readStored(env: BrowserEnv): string | null {
	try {
		return env.storage?.getItem(STORAGE_KEY) ?? null;
	} catch {
		return null;
	}
}

/** Detects the language once at startup, then mirrors it into `<html lang>` and the URL. */
export function initLang(env: BrowserEnv = browserEnv()): Lang {
	current = detectLang({ search: env.location.search, stored: readStored(env), languages: env.languages });
	apply(env, current);
	stopFollowing?.();
	const stops = ["popstate", LOCATION_EVENT].map((type) => env.listen(type, () => followUrl(env)));
	stopFollowing = () => stops.forEach((stop) => stop());
	notify();
	return current;
}

/**
 * A manual switch (PRD 7.2): remembered in localStorage and mirrored into `<html lang>` and the URL without a reload.
 * On a result page pass the shown commit as `sha`, so `?lang=` and `?sha=` change in the same replaceState.
 */
export function setLang(lang: Lang, options: { sha?: string | null } = {}, env: BrowserEnv = browserEnv()): void {
	try {
		env.storage?.setItem(STORAGE_KEY, lang);
	} catch {
		// storage full or blocked: the switch still applies for this page
	}
	current = lang;
	apply(env, lang, options.sha);
	notify();
}

export function getLang(): Lang {
	return current;
}

export function subscribeLang(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

export function useLang(): Lang {
	return useSyncExternalStore(subscribeLang, getLang, getLang);
}

function lookup(dict: Dict, key: DictKey): string | undefined {
	let value: unknown = dict;
	for (const part of key.split(".")) {
		value = typeof value === "object" && value !== null ? (value as Record<string, unknown>)[part] : undefined;
	}
	return typeof value === "string" ? value : undefined;
}

/** Looks the key up in the language's dictionary (falling back to English) and fills `{name}` placeholders. */
export function t(key: DictKey, vars: Record<string, string | number> = {}, lang: Lang = current): string {
	const template = lookup(DICTS[lang], key) ?? lookup(en, key) ?? key;
	return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match));
}

export function formatNumber(value: number, lang: Lang = current): string {
	return new Intl.NumberFormat(lang).format(value);
}

export function formatSeconds(milliseconds: number, lang: Lang = current): string {
	return new Intl.NumberFormat(lang, { style: "unit", unit: "second", unitDisplay: "short", maximumFractionDigits: 1 }).format(milliseconds / 1000);
}

export function formatDateTime(iso: string, lang: Lang = current): string {
	return new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
}

export function pluralCategory(count: number, lang: Lang = current): Intl.LDMLPluralRule {
	return new Intl.PluralRules(lang).select(count);
}
