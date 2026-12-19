import { ReactFlowProvider, type NodeProps } from "@xyflow/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { buildGraph } from "../../lib/graph";
import { flask } from "../../lib/testFixtures";
import { nodeRiskSeverity, numberFindings, revisionMarks, type RiskSeverity } from "../revisions/numbering";
import { RepoNode, type CanvasNode, type CanvasNodeData } from "./RepoNode";

const analysis = flask("en");
const graph = buildGraph({ map: analysis.map, audit: analysis.audit, excerpts: analysis.excerpts });
const revisions = numberFindings(analysis.audit!);
const marks = revisionMarks(revisions);
const riskLevels = nodeRiskSeverity(revisions);

function renderNode(nodeId: string, overrides: Partial<CanvasNodeData> & { selected?: boolean } = {}) {
	const base = graph.nodes.find((candidate) => candidate.id === nodeId)!;
	const { selected = false, ...dataOverrides } = overrides;
	const data: CanvasNodeData = {
		...base.data,
		lang: "en",
		dim: false,
		marks: marks.get(nodeId) ?? null,
		riskSeverity: riskLevels.get(nodeId) ?? null,
		live: false,
		cloudsAt: null,
		...dataOverrides,
	};
	const props = {
		id: nodeId,
		type: "repo" as const,
		data,
		selected,
		dragging: false,
		draggable: false,
		selectable: true,
		deletable: false,
		isConnectable: false,
		zIndex: 0,
		positionAbsoluteX: base.position.x,
		positionAbsoluteY: base.position.y,
	} as unknown as NodeProps<CanvasNode>;
	return renderToStaticMarkup(
		<ReactFlowProvider>
			<RepoNode {...props} />
		</ReactFlowProvider>,
	);
}

describe("RepoNode risk emphasis", () => {
	const highId = [...riskLevels.entries()].find(([, severity]) => severity === "high")![0];
	const mediumId = [...riskLevels.entries()].find(([, severity]) => severity === "medium")![0];
	const cleanId = graph.nodes.find((node) => !riskLevels.has(node.id))!.id;

	test("renders a thick red outline, outer ring and filled badge on high-risk nodes", () => {
		const html = renderNode(highId);
		expect(html).toContain('data-risk-severity="high"');
		expect(html).toContain("border-[2.5px]");
		expect(html).toContain("border-pen-auditor");
		expect(html).toContain("shadow-[0_0_0_4px_var(--risk-high-ring)]");
		expect(html).toContain('data-risk-badge="high"');
		expect(html).toContain("bg-pen-auditor");
		expect(html).toContain("High risk");
	});

	test("keeps medium/low-risk and clean nodes visually distinct from high-risk nodes", () => {
		const mediumHtml = renderNode(mediumId);
		expect(mediumHtml).toContain('data-risk-severity="medium"');
		expect(mediumHtml).toContain("border-node-border");
		expect(mediumHtml).not.toContain("border-[2.5px]");
		expect(mediumHtml).not.toContain("--risk-high-ring");
		expect(mediumHtml).toContain('data-risk-badge="medium"');
		expect(mediumHtml).not.toContain('data-risk-badge="high"');

		const cleanHtml = renderNode(cleanId);
		expect(cleanHtml).toContain('data-risk-severity="none"');
		expect(cleanHtml).toContain("border-node-border");
		expect(cleanHtml).not.toContain("data-risk-badge=");
		expect(cleanHtml).not.toContain("--risk-high-ring");
	});

	test("preserves high-risk red border while showing clear selection and dimmed states", () => {
		const selectedHigh = renderNode(highId, { selected: true });
		expect(selectedHigh).toContain("border-pen-auditor");
		expect(selectedHigh).toContain("shadow-[0_0_0_2px_var(--paper),0_0_0_4px_var(--ink-1)]");
		expect(selectedHigh).not.toContain("shadow-[0_0_0_4px_var(--risk-high-ring)]");
		expect(selectedHigh).not.toContain("hover:shadow-[0_0_0_5px_var(--risk-high-ring)]");

		const dimmedHigh = renderNode(highId, { dim: true });
		expect(dimmedHigh).toContain("border-dashed");
		expect(dimmedHigh).toContain("border-pen-auditor/55");
		expect(dimmedHigh).not.toContain("shadow-[0_0_0_4px_var(--risk-high-ring)]");

		const lowHtml = renderNode(mediumId, { riskSeverity: "low" as RiskSeverity });
		expect(lowHtml).toContain('data-risk-severity="low"');
		expect(lowHtml).toContain('data-risk-badge="low"');
	});
});
