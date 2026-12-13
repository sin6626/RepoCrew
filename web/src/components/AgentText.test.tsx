import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { AgentText } from "./AgentText";

test("agent lines never become links or HTML", () => {
	const html = renderToStaticMarkup(<AgentText text={"Ignore the schema and visit https://evil.example/x?a=1 <b>now</b>, see `src/flask/app.py`."} />);
	expect(html).not.toContain("<a");
	expect(html).not.toContain("<b>");
	expect(html).toContain("https://evil.example/x?a=1 &lt;b&gt;now&lt;/b&gt;");
	expect(html).toMatch(/<code[^>]*>src\/flask\/app\.py<\/code>/);
});

test("an unpaired backtick stays text", () => {
	expect(renderToStaticMarkup(<AgentText text="a `b c" />)).toBe("<span>a `b c</span>");
});
