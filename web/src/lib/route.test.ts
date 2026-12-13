import { describe, expect, it, vi } from "vitest";
import { LOCATION_EVENT } from "./i18n";
import { homeHref, navigate, parseRoute, tourHref } from "./route";

const SHA = "49943b5a94413a530761350f04e896f76e8d620e";

describe("parseRoute", () => {
	it("matches home and tour, normalizing lang and sha", () => {
		expect(parseRoute("/", "")).toEqual({ name: "home", lang: null });
		expect(parseRoute("/", "?lang=zh-TW")).toEqual({ name: "home", lang: "zh" });
		expect(parseRoute("/tour/Pallets/Flask", `?lang=ja&sha=${SHA.toUpperCase()}`)).toEqual({ name: "tour", owner: "pallets", repo: "flask", lang: "ja", sha: SHA });
		expect(parseRoute("/tour/pallets/flask/", "?lang=fr&sha=abc")).toEqual({ name: "tour", owner: "pallets", repo: "flask", lang: null, sha: null });
		expect(parseRoute("/tour/sindresorhus/escape-string-regexp", "")).toMatchObject({ name: "tour", repo: "escape-string-regexp" });
	});

	it("rejects anything that is not a repository", () => {
		for (const path of ["/tour/pallets", "/tour/a/b/c", "/tour/-bad/flask", "/tour/pallets/..", "/tour/%E0%A4%A/x", "/elsewhere"]) {
			expect(parseRoute(path, "").name).toBe("not_found");
		}
	});

	it("round-trips the hrefs it builds", () => {
		const href = tourHref("pallets", "flask", { lang: "ko", sha: SHA });
		expect(href).toBe(`/tour/pallets/flask?lang=ko&sha=${SHA}`);
		const url = new URL(href, "https://repocrew.sin6626.me");
		expect(parseRoute(url.pathname, url.search)).toEqual({ name: "tour", owner: "pallets", repo: "flask", lang: "ko", sha: SHA });
		expect(tourHref("pallets", "flask")).toBe("/tour/pallets/flask");
		expect(homeHref("en")).toBe("/?lang=en");
	});

	it("navigates with pushState and tells subscribers", () => {
		const pushState = vi.fn();
		const dispatchEvent = vi.fn((_event: Event) => true);
		navigate("/tour/pallets/flask?lang=en", { history: { pushState } as unknown as History, dispatchEvent });
		expect(pushState).toHaveBeenCalledWith(null, "", "/tour/pallets/flask?lang=en");
		expect(dispatchEvent.mock.calls[0][0]).toMatchObject({ type: LOCATION_EVENT });
	});
});
