import dagre from "@dagrejs/dagre";
import type { Edge, Node } from "@xyflow/react";
import type { ArchitectureMap, AuditReport, Excerpt, GraphEdge, GraphNode } from "./contract.gen";

export const NODE_WIDTH = 240;
export const NODE_HEIGHT = 88;
const LAYOUT = { rankdir: "LR", nodesep: 40, ranksep: 120, marginx: 24, marginy: 24 } as const;

export interface RepoNodeData extends Record<string, unknown> {
	node: GraphNode;
	/** Highlight and risk counts. `null` until both the map and the audit exist (no half-computed badges). */
	badges: { highlights: number; risks: number } | null;
}

export interface RepoEdgeData extends Record<string, unknown> {
	edge: GraphEdge;
}

export type RepoFlowNode = Node<RepoNodeData, "repo">;
export type RepoFlowEdge = Edge<RepoEdgeData, "repo">;

export interface GraphInput {
	map: ArchitectureMap;
	audit?: AuditReport | null;
	excerpts?: readonly Excerpt[];
}

export interface Neighborhood {
	nodeIds: Set<string>;
	edgeIds: Set<string>;
	upstream: string[];
	downstream: string[];
}

export interface RepoGraph {
	nodes: RepoFlowNode[];
	edges: RepoFlowEdge[];
	/** 1-based left-to-right column index from the layout, matching the List view's layer numbers. */
	layerOf: (nodeId: string) => number;
	/** The node, the nodes one edge upstream and downstream, and the edges between them (V1-04 highlight). */
	neighborhood: (nodeId: string) => Neighborhood;
	excerptFor: (path: string) => Excerpt | null;
	/** Every line an Auditor finding cites in this file, ascending. The red citation style is Auditor-only (TechStack 6.2, 6.3). */
	citedLines: (path: string) => number[];
}

/**
 * Lays the map out with dagre. Only ids, edges and the fixed 240x88 card size go into the layout, never any text,
 * so the four languages of one commit land on exactly the same coordinates (PRD 7.5).
 */
export function layoutPositions(map: ArchitectureMap): Map<string, { x: number; y: number }> {
	const graph = new dagre.graphlib.Graph({ multigraph: true });
	graph.setGraph({ ...LAYOUT });
	graph.setDefaultEdgeLabel(() => ({}));
	const ids = new Set(map.nodes.map((node) => node.id));
	for (const node of map.nodes) graph.setNode(node.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
	for (const edge of map.edges) if (ids.has(edge.from) && ids.has(edge.to)) graph.setEdge(edge.from, edge.to, {}, edge.id);
	dagre.layout(graph);
	const positions = new Map<string, { x: number; y: number }>();
	for (const node of map.nodes) {
		const { x, y } = graph.node(node.id);
		positions.set(node.id, { x: x - NODE_WIDTH / 2, y: y - NODE_HEIGHT / 2 });
	}
	return positions;
}

function badgeCounts(map: ArchitectureMap, audit: AuditReport | null | undefined): Map<string, { highlights: number; risks: number }> | null {
	if (!audit) return null;
	const counts = new Map(map.nodes.map((node) => [node.id, { highlights: 0, risks: 0 }]));
	for (const finding of audit.findings) {
		for (const nodeId of new Set(finding.nodeIds ?? [])) {
			const count = counts.get(nodeId);
			if (!count) continue;
			if (finding.type === "highlight") count.highlights += 1;
			else count.risks += 1;
		}
	}
	return counts;
}

export function buildGraph({ map, audit = null, excerpts = [] }: GraphInput): RepoGraph {
	const positions = layoutPositions(map);
	const badges = badgeCounts(map, audit);
	const ids = new Set(map.nodes.map((node) => node.id));
	const edges = map.edges.filter((edge) => ids.has(edge.from) && ids.has(edge.to));
	const columns = [...new Set([...positions.values()].map((position) => position.x))].sort((a, b) => a - b);
	const layers = new Map(map.nodes.map((node) => [node.id, columns.indexOf(positions.get(node.id)!.x) + 1]));

	return {
		nodes: map.nodes.map((node) => ({
			id: node.id,
			type: "repo",
			position: positions.get(node.id)!,
			width: NODE_WIDTH,
			height: NODE_HEIGHT,
			data: { node, badges: badges?.get(node.id) ?? null },
		})),
		edges: edges.map((edge) => ({ id: edge.id, type: "repo", source: edge.from, target: edge.to, label: edge.label, data: { edge } })),
		layerOf(nodeId) {
			return layers.get(nodeId) ?? 1;
		},
		neighborhood(nodeId) {
			const touching = edges.filter((edge) => edge.from === nodeId || edge.to === nodeId);
			const upstream = touching.filter((edge) => edge.to === nodeId).map((edge) => edge.from);
			const downstream = touching.filter((edge) => edge.from === nodeId).map((edge) => edge.to);
			return {
				nodeIds: new Set(ids.has(nodeId) ? [nodeId, ...upstream, ...downstream] : []),
				edgeIds: new Set(touching.map((edge) => edge.id)),
				upstream: [...new Set(upstream)],
				downstream: [...new Set(downstream)],
			};
		},
		excerptFor(path) {
			return excerpts.find((excerpt) => excerpt.path === path) ?? null;
		},
		citedLines(path) {
			const refs = audit?.findings.flatMap((finding) => finding.evidence) ?? [];
			const lines = new Set<number>();
			for (const ref of refs) {
				if (ref.path !== path) continue;
				const start = ref.startLine ?? ref.endLine;
				const end = ref.endLine ?? ref.startLine;
				if (start == null || end == null) continue;
				for (let line = Math.min(start, end); line <= Math.max(start, end); line += 1) lines.add(line);
			}
			return [...lines].sort((a, b) => a - b);
		},
	};
}
