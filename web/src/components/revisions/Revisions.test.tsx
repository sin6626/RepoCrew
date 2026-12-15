import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { replayState } from "../../lib/run";
import { flask } from "../../lib/testFixtures";
import { numberFindings } from "./numbering";
import { Revisions } from "./Revisions";

// The text a reader sees: tags dropped, entities decoded, and AgentText's backticks gone.
const shown = (html: string) =>
	html
		.replace(/<[^>]+>/g, "")
		.replaceAll("&quot;", '"')
		.replaceAll("&#x27;", "'")
		.replaceAll("&lt;", "<")
		.replaceAll("&gt;", ">")
		.replaceAll("&amp;", "&");
const plain = (text: string) => text.replaceAll("`", "");

test("every finding says why, between its title and its evidence", () => {
	const analysis = flask("en");
	const revisions = numberFindings(analysis.audit!);
	const run = { ...replayState(analysis, false), rerun: () => {}, retryAuditor: () => {} };
	const html = renderToStaticMarkup(<Revisions run={run} revisions={revisions} repo={analysis.repo} lang="en" open onOpenChange={() => {}} onOpenNode={() => {}} />);
	const items = html.split("<li ").slice(1).map(shown);
	expect(items).toHaveLength(revisions.length);
	items.forEach((item, index) => {
		const { finding } = revisions[index];
		const detail = item.indexOf(plain(finding.detail));
		expect(detail).toBeGreaterThan(item.indexOf(plain(finding.title)));
		if (finding.evidence.length) expect(detail).toBeLessThan(item.indexOf(finding.evidence[0].path));
	});
});
