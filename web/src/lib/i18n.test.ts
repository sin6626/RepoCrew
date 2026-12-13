import { describe, expect, it, vi } from "vitest";
import { type BrowserEnv, LOCATION_EVENT, STORAGE_KEY, detectLang, formatSeconds, getLang, initLang, matchLang, setLang, t } from "./i18n";

function fakeEnv(href: string, stored: string | null, languages: string[]) {
	const store = new Map(stored ? [[STORAGE_KEY, stored]] : []);
	const location = { href, search: new URL(href).search };
	const handlers = new Map<string, Set<() => void>>();
	const env: BrowserEnv & { events: string[]; fire: (type: string) => void; visit: (path: string) => void } = {
		location,
		history: {
			state: null,
			replaceState: vi.fn((_state: unknown, _title: string, url?: string | URL | null) => {
				location.href = new URL(String(url), location.href).href;
				location.search = new URL(location.href).search;
			}),
		},
		storage: { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => void store.set(key, value) },
		languages,
		root: { lang: "" },
		dispatch: (event) => {
			env.events.push(event.type);
			env.fire(event.type);
			return true;
		},
		listen: (type, handler) => {
			if (!handlers.has(type)) handlers.set(type, new Set());
			handlers.get(type)!.add(handler);
			return () => handlers.get(type)!.delete(handler);
		},
		fire: (type) => handlers.get(type)?.forEach((handler) => handler()),
		/** What the browser does on pushState or on back/forward: the URL changes, nothing else. */
		visit: (path) => {
			location.href = new URL(path, location.href).href;
			location.search = new URL(location.href).search;
		},
		events: [],
	};
	return { env, store };
}

describe("PRD 7.1 detection order", () => {
	it("1. the URL `lang` wins over everything", () => {
		expect(detectLang({ search: "?lang=ko", stored: "ja", languages: ["zh-CN"] })).toBe("ko");
	});
	it("2. then the language the user picked last time", () => {
		expect(detectLang({ search: "?lang=fr", stored: "ja", languages: ["zh-CN"] })).toBe("ja");
	});
	it("3. then navigator.languages in order, by prefix (zh-TW and zh-HK map to zh)", () => {
		expect(detectLang({ search: "", stored: null, languages: ["fr-FR", "zh-TW", "en-US"] })).toBe("zh");
		expect(detectLang({ search: "", stored: "xx", languages: ["ko-KR"] })).toBe("ko");
		expect(detectLang({ search: "", stored: null, languages: ["ja-JP"] })).toBe("ja");
	});
	it("4. then English", () => {
		expect(detectLang({ search: "", stored: null, languages: ["fr-FR", "de"] })).toBe("en");
		expect(detectLang({ search: "", stored: null, languages: [] })).toBe("en");
	});
	it("maps prefixes only", () => {
		expect([matchLang("zh-HK"), matchLang("ZH_cn"), matchLang("en-GB"), matchLang("zhx"), matchLang("")]).toEqual(["zh", "zh", "en", null, null]);
	});
});

describe("applying the language", () => {
	it("startup mirrors the detected language into <html lang> and ?lang= without touching storage", () => {
		const { env, store } = fakeEnv("https://repocrew.sin6626.me/tour/pallets/flask?sha=abc#x", null, ["ja-JP"]);
		expect(initLang(env)).toBe("ja");
		expect(env.root.lang).toBe("ja");
		expect(env.history.replaceState).toHaveBeenCalledWith(null, "", "/tour/pallets/flask?sha=abc&lang=ja#x");
		expect(env.events).toEqual([LOCATION_EVENT]);
		expect(store.has(STORAGE_KEY)).toBe(false);
	});

	it("a manual switch is remembered and synced without a reload", () => {
		const { env, store } = fakeEnv("https://repocrew.sin6626.me/?lang=en", null, ["en-US"]);
		initLang(env);
		expect(env.history.replaceState).not.toHaveBeenCalled();
		setLang("ko", {}, env);
		expect([getLang(), env.root.lang, store.get(STORAGE_KEY), new URL(env.location.href).searchParams.get("lang")]).toEqual(["ko", "ko", "ko", "ko"]);
	});
});

describe("following the URL (back, forward and in-app navigation)", () => {
	const SHA = "49943b5a94413a530761350f04e896f76e8d620e";

	it("back to /?lang=en after switching to zh restores en everywhere but leaves the user's choice in storage", () => {
		const { env, store } = fakeEnv("https://repocrew.sin6626.me/?lang=en", null, ["en-US"]);
		initLang(env);
		env.visit("/tour/pallets/flask?lang=en");
		env.fire(LOCATION_EVENT);
		setLang("zh", { sha: SHA }, env);
		expect([getLang(), env.root.lang, store.get(STORAGE_KEY)]).toEqual(["zh", "zh", "zh"]);
		env.visit("/?lang=en");
		env.fire("popstate");
		expect([getLang(), env.root.lang, store.get(STORAGE_KEY)]).toEqual(["en", "en", "zh"]);
		env.visit("/tour/pallets/flask?lang=ja");
		env.fire(LOCATION_EVENT);
		expect([getLang(), env.root.lang, store.get(STORAGE_KEY)]).toEqual(["ja", "ja", "zh"]);
	});

	it("ignores URLs without a usable ?lang=", () => {
		const { env } = fakeEnv("https://repocrew.sin6626.me/?lang=ko", null, []);
		initLang(env);
		for (const path of ["/", "/?lang=fr"]) {
			env.visit(path);
			env.fire("popstate");
			expect([getLang(), env.root.lang]).toEqual(["ko", "ko"]);
		}
	});

	it("switching language on a result page updates ?lang= and ?sha= in one replaceState", () => {
		const { env } = fakeEnv("https://repocrew.sin6626.me/tour/pallets/flask?lang=en", null, []);
		initLang(env);
		env.events.length = 0;
		setLang("ja", { sha: SHA }, env);
		expect(env.history.replaceState).toHaveBeenCalledTimes(1);
		expect(env.history.replaceState).toHaveBeenCalledWith(null, "", `/tour/pallets/flask?lang=ja&sha=${SHA}`);
		expect(env.events).toEqual([LOCATION_EVENT]);
		setLang("ja", { sha: SHA }, env);
		expect(env.history.replaceState).toHaveBeenCalledTimes(1);
		setLang("ko", { sha: null }, env);
		expect(env.location.href).toBe("https://repocrew.sin6626.me/tour/pallets/flask?lang=ko");
	});
});

describe("t() and Intl", () => {
	it("interpolates, falls back to English, and leaves unknown placeholders alone", () => {
		expect(t("errors.client_rate_limited", { seconds: 42 }, "zh")).toBe("你的网络最近发起的分析较多，请 42 秒后再试。");
		expect(t("actions.wait", {}, "en")).toBe("Wait {seconds} s");
		expect(t("languages.ko", {}, "en")).toBe("한국어");
	});
	it("formats with the current language", () => {
		expect(formatSeconds(4800, "en")).toBe("4.8 sec");
		expect(formatSeconds(4800, "ja")).toBe("4.8 秒");
	});
});
