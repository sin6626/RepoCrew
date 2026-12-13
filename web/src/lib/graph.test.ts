import { describe, expect, it } from "vitest";
import { NODE_HEIGHT, NODE_WIDTH, buildGraph } from "./graph";
import { LANGS } from "./i18n";
import { flask } from "./testFixtures";

describe("buildGraph", () => {
	it("puts every node of the same structure on exactly the same coordinates in all four languages", () => {
		const layouts = LANGS.map((lang) => {
			const analysis = flask(lang);
			return buildGraph(analysis).nodes.map((node) => [node.id, node.position.x, node.position.y]);
		});
		expect(new Set(LANGS.map((lang) => flask(lang).map.nodes.map((node) => node.label).join("|"))).size).toBe(4);
		for (const layout of layouts.slice(1)) expect(layout).toEqual(layouts[0]);
		const graph = buildGraph(flask("en"));
		expect(graph.nodes.every((node) => node.width === NODE_WIDTH && node.height === NODE_HEIGHT && node.type === "repo")).toBe(true);
		expect(new Set(graph.nodes.map((node) => `${node.position.x},${node.position.y}`)).size).toBe(graph.nodes.length);
	});

	it("keeps coordinates when only the text changes, even to very long labels", () => {
		const analysis = flask("en");
		const longer = { ...analysis.map, nodes: analysis.map.nodes.map((node) => ({ ...node, label: node.label.repeat(12) })), edges: analysis.map.edges.map((edge) => ({ ...edge, label: edge.label.repeat(12) })) };
		expect(buildGraph({ map: longer }).nodes.map((node) => node.position)).toEqual(buildGraph({ map: analysis.map }).nodes.map((node) => node.position));
	});

	it("maps edges to React Flow and skips edges to unknown nodes", () => {
		const { map } = flask("en");
		const graph = buildGraph({ map: { ...map, edges: [...map.edges, { ...map.edges[0], id: "ghost", to: "missing" }] } });
		expect(graph.edges).toHaveLength(map.edges.length);
		expect(graph.edges[0]).toMatchObject({ id: map.edges[0].id, source: map.edges[0].from, target: map.edges[0].to, label: map.edges[0].label, type: "repo" });
	});

	it("only adds badges once both the map and the audit exist", () => {
		const analysis = flask("en");
		expect(buildGraph({ map: analysis.map }).nodes.every((node) => node.data.badges === null)).toBe(true);
		const nodes = buildGraph(analysis).nodes;
		const total = (key: "highlights" | "risks") => nodes.reduce((sum, node) => sum + node.data.badges![key], 0);
		const expected = (type: "highlight" | "risk") => analysis.audit!.findings.filter((finding) => finding.type === type).reduce((sum, finding) => sum + new Set(finding.nodeIds).size, 0);
		expect([total("highlights"), total("risks")]).toEqual([expected("highlight"), expected("risk")]);
		expect(total("highlights") + total("risks")).toBeGreaterThan(0);
	});

	it("cites only the lines Auditor findings point at, never lines the map alone names (BUG-07)", () => {
		const analysis = flask("en");
		const nodeOnly = analysis.map.nodes.flatMap((node) => node.files).find((ref) => ref.startLine != null && !analysis.audit!.findings.some((finding) => finding.evidence.some((evidence) => evidence.path === ref.path)))!;
		expect(nodeOnly).toBeDefined();
		expect(buildGraph(analysis).citedLines(nodeOnly.path)).toEqual([]);
		expect(buildGraph({ map: analysis.map }).nodes.length).toBeGreaterThan(0);
		for (const ref of analysis.map.nodes.flatMap((node) => node.files)) expect(buildGraph({ map: analysis.map, excerpts: analysis.excerpts }).citedLines(ref.path)).toEqual([]);

		const finding = analysis.audit!.findings.find((candidate) => candidate.evidence.some((ref) => ref.startLine != null))!;
		const path = finding.evidence.find((ref) => ref.startLine != null)!.path;
		const expected = new Set<number>();
		for (const ref of finding.evidence.filter((candidate) => candidate.path === path && candidate.startLine != null)) {
			for (let line = ref.startLine!; line <= (ref.endLine ?? ref.startLine!); line += 1) expected.add(line);
		}
		expect(buildGraph({ map: analysis.map, audit: { headline: "", findings: [finding] } }).citedLines(path)).toEqual([...expected].sort((a, b) => a - b));
	});

	it("derives the neighborhood, the excerpt and the cited lines", () => {
		const analysis = flask("en");
		const graph = buildGraph(analysis);
		const hub = analysis.map.nodes.map((node) => node.id).sort((a, b) => graph.neighborhood(b).edgeIds.size - graph.neighborhood(a).edgeIds.size)[0];
		const around = graph.neighborhood(hub);
		const touching = analysis.map.edges.filter((edge) => edge.from === hub || edge.to === hub);
		expect([...around.edgeIds].sort()).toEqual(touching.map((edge) => edge.id).sort());
		expect(around.upstream.sort()).toEqual([...new Set(touching.filter((edge) => edge.to === hub).map((edge) => edge.from))].sort());
		expect(around.downstream.sort()).toEqual([...new Set(touching.filter((edge) => edge.from === hub).map((edge) => edge.to))].sort());
		expect(around.nodeIds).toEqual(new Set([hub, ...around.upstream, ...around.downstream]));
		expect(graph.neighborhood("missing")).toMatchObject({ upstream: [], downstream: [] });

		const excerpt = analysis.excerpts[0];
		expect(graph.excerptFor(excerpt.path)).toEqual(excerpt);
		expect(graph.excerptFor("not/read.py")).toBeNull();

		const cited = analysis.audit!.findings.flatMap((finding) => finding.evidence).find((ref) => ref.startLine != null && ref.endLine != null)!;
		const lines = graph.citedLines(cited.path);
		expect(lines).toContain(cited.startLine);
		expect(lines).toContain(cited.endLine);
		expect(lines).toEqual([...lines].sort((a, b) => a - b));
		expect(graph.citedLines("not/cited.py")).toEqual([]);
	});
});
