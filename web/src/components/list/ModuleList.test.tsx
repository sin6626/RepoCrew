import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { buildGraph } from "../../lib/graph";
import { fileUrl } from "../../lib/links";
import { flask } from "../../lib/testFixtures";
import { numberFindings, revisionMarks } from "../revisions/numbering";
import { ModuleList } from "./ModuleList";

const analysis = flask("en");
const graph = buildGraph({ map: analysis.map, audit: analysis.audit, excerpts: analysis.excerpts });
const marks = revisionMarks(numberFindings(analysis.audit!));
const list = (props: Partial<Parameters<typeof ModuleList>[0]> = {}) =>
	renderToStaticMarkup(<ModuleList graph={graph} marks={marks} focus={null} selectedId={null} repo="pallets/flask" pinnedRepo={analysis.repo} lang="en" header={null} bottom={80} onSelect={() => {}} {...props} />);
const cards = (html: string) => html.split("<li>").slice(1);
const order = [...graph.nodes].sort((a, b) => a.position.x - b.position.x || a.position.y - b.position.y);

test("every module once, in drawing order, with its layer, files, links and Auditor's marks", () => {
	const html = list();
	expect(cards(html)).toHaveLength(graph.nodes.length);
	const titles = [...html.matchAll(/<span class="text-16[^"]*">([^<]*)<\/span>/g)].map((match) => match[1].replaceAll("&amp;", "&"));
	expect(titles).toEqual(order.map((node) => node.data.node.label));
	const columns = [...new Set(order.map((node) => node.position.x))];
	cards(html).forEach((card, index) => {
		const node = order[index];
		const near = graph.neighborhood(node.id);
		expect(card).toContain(`Layer ${columns.indexOf(node.position.x) + 1}`);
		expect(card).toContain(`Upstream ${near.upstream.length} · Downstream ${near.downstream.length}`);
		expect(card).toContain(node.data.node.files.length === 1 ? "1 file" : `${node.data.node.files.length} files`);
		for (const file of node.data.node.files.slice(0, 3)) {
			expect(card).toContain(file.path);
			expect(card).toContain(`href="${fileUrl(analysis.repo, file)}"`);
		}
		for (const mark of marks.get(node.id) ?? []) expect(card).toContain(`△${mark}`);
	});
	expect([...marks.values()].flat().length).toBeGreaterThan(0);
});

test("list cards cap inline key file chips at 3 and render a +N overflow indicator", () => {
	const cloned = structuredClone(analysis);
	cloned.map.nodes[0].files = [
		{ path: "src/flask/a.py" },
		{ path: "src/flask/b.py" },
		{ path: "src/flask/c.py" },
		{ path: "src/flask/d.py" },
		{ path: "src/flask/e.py" },
	];
	const customGraph = buildGraph({ map: cloned.map, audit: cloned.audit, excerpts: cloned.excerpts });
	const html = list({ graph: customGraph });
	expect(html).toContain("src/flask/a.py");
	expect(html).toContain("src/flask/b.py");
	expect(html).toContain("src/flask/c.py");
	expect(html).not.toContain("src/flask/d.py");
	expect(html).not.toContain("src/flask/e.py");
	expect(html).toContain("+2");
});

test("the tour step's modules are inked, the rest dashed; the picked one is current", () => {
	const [first, second] = order;
	const html = list({ focus: { nodeIds: new Set([first.id, second.id]), edgeIds: new Set() }, selectedId: first.id });
	const [a, b, c] = cards(html);
	expect(a).toContain('aria-current="true"');
	expect(b).toMatch(/class="[^"]* border-ink-1"/);
	expect(b).not.toContain("aria-current");
	expect(c).toContain("border-dashed");
});
