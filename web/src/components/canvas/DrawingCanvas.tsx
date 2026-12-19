import { Background, BackgroundVariant, Panel, ReactFlow, useReactFlow, useViewportStore, type FitViewOptions, type NodeChangeset } from "@xyflow/react";
import { Maximize, Minus, Plus } from "lucide-react";
import { useMemo, useState, type KeyboardEvent } from "react";
import type { Neighborhood, RepoGraph } from "../../lib/graph";
import { t, type Lang } from "../../lib/i18n";
import type { Theme } from "../../theme/theme";
import type { RiskSeverity } from "../revisions/numbering";
import { Tooltip } from "../ui/tooltip";
import { useNarrow } from "../ui/use-compact";
import { ArrowMarkers, EDGE_INK_MS, RepoEdge, type CanvasEdge } from "./RepoEdge";
import { RepoNode, type CanvasNode } from "./RepoNode";

const NODE_TYPES = { repo: RepoNode };
const EDGE_TYPES = { repo: RepoEdge };
export const MIN_ZOOM = 0.25;
/** Below 768px the zoom controls are one row of 44px buttons, 16px off the bottom edge (or the given offset). */
export const ZOOM_STRIP = 44;
const MAX_ZOOM = 2;
// 6.6: Architect's edges are inked within 600ms in all: 360ms each, started left to right over 240ms.
const EDGE_SPREAD_MS = 240;

export type Focus = Pick<Neighborhood, "nodeIds" | "edgeIds">;

export interface DrawingCanvasProps {
	graph: RepoGraph;
	repo: string;
	lang: Lang;
	theme: Theme;
	/** Everything outside `focus` turns into construction lines. U3's drawer and tour pass their own focus. */
	focus: Focus | null;
	selectedId: string | null;
	onSelect: (nodeId: string | null) => void;
	fitViewOptions: FitViewOptions;
	/** △ numbers per node from the revision table, once the audit exists. */
	marks: Map<string, number[]> | null;
	/** Highest audit risk severity per node, once the audit exists. */
	riskLevels?: Map<string, RiskSeverity> | null;
	/** The tour drives the camera, so the zoom controls step aside while it runs. */
	controlsHidden?: boolean;
	/** Bottom offset of the zoom controls, so they clear the title block's mobile row. */
	controlsClassName?: string;
	/** Below 768px: the bottom corner the zoom strip sits in, the one no panel takes. */
	controlsSide?: "left" | "right";
	/** A live run is on screen and motion is allowed: the v2 signature motion may play (P7). */
	live: boolean;
	/** Lowest zoom for fitting and zooming out; a half-width duel drawing needs less than the full page. */
	minZoom?: number;
}

/**
 * The drawing (TechStack 6.4): one theme source through `forceColorMode`, two grid layers, zoom 0.25 to 2. Positions
 * come from graph.ts and never depend on text, so a theme or language switch leaves the viewport where it is.
 */
export function DrawingCanvas({ graph, repo, lang, theme, focus, selectedId, onSelect, fitViewOptions, marks, riskLevels = null, controlsHidden = false, controlsClassName = "", controlsSide = "right", live, minZoom = MIN_ZOOM }: DrawingCanvasProps) {
	const flow = useReactFlow();
	// The drawing mounts once per structure (TourView keys it), so this is its one inking: it starts now if the drawing
	// first appears in a live run, and never otherwise. Edges and clouds keep no other memory of having been drawn.
	const [inkStart] = useState(() => (live ? performance.now() : null));
	// When the revision clouds first appear: drawn only if that happens in a live run, and not before the edges are inked.
	const [cloudsAt, setCloudsAt] = useState<number | null | undefined>(undefined);
	if (marks && cloudsAt === undefined) setCloudsAt(live ? Math.max(performance.now(), (inkStart ?? -Infinity) + EDGE_INK_MS + EDGE_SPREAD_MS) : null);
	// The order edges are inked in: by where they start, then where they end, so the pen works left to right.
	const drawOrder = useMemo(() => {
		const x = new Map(graph.nodes.map((node) => [node.id, node.position.x]));
		const sorted = [...graph.edges].sort((a, b) => x.get(a.source)! - x.get(b.source)! || x.get(a.target)! - x.get(b.target)!);
		return new Map(sorted.map((edge, index) => [edge.id, (index * EDGE_SPREAD_MS) / Math.max(sorted.length - 1, 1)]));
	}, [graph]);
	const nodes = useMemo<CanvasNode[]>(
		() =>
			graph.nodes.map((node) => {
				// React Flow keeps a node's handle positions only if the node passed in carries its measured size. Without it
				// every new node object (a click, the tour, the audit, a language) drops them, no edge has an end for a frame,
				// and all edges unmount and mount again.
				const measured = flow.getInternalNode(node.id)?.measured;
				return {
					...node,
					...(measured?.width && measured.height ? { measured } : {}),
					selected: node.id === selectedId,
					ariaLabel: `${node.data.node.label}, ${t(`drawing.kind.${node.data.node.kind}`, {}, lang)}`,
					data: {
						...node.data,
						lang,
						dim: focus ? !focus.nodeIds.has(node.id) : false,
						marks: marks?.get(node.id) ?? null,
						riskSeverity: riskLevels?.get(node.id) ?? null,
						live,
						cloudsAt: cloudsAt ?? null,
					},
				};
			}),
		[flow, graph, selectedId, focus, lang, marks, riskLevels, live, cloudsAt],
	);
	const edges = useMemo<CanvasEdge[]>(() => {
		const seen = new Map<string, number>();
		return graph.edges.map((edge) => {
			const pair = [edge.source, edge.target].sort().join(" ");
			const slot = seen.get(pair) ?? 0;
			seen.set(pair, slot + 1);
			const state = focus ? (focus.edgeIds.has(edge.id) ? "focus" : "dim") : "normal";
			return { ...edge, data: { edge: edge.data!.edge, slot, state, live, inkAt: inkStart === null ? null : inkStart + (drawOrder.get(edge.id) ?? 0) } };
		});
	}, [graph, focus, live, drawOrder, inkStart]);

	// Mouse clicks and keyboard Enter/Space on a focused node both arrive as a `select` change.
	function onNodesChange(changes: NodeChangeset<CanvasNode>) {
		const picked = changes.getByType("select").find((change) => change.selected);
		if (picked) onSelect(picked.id);
	}

	return (
		<div
			className="size-full"
			onKeyDown={(event: KeyboardEvent) => {
				if (event.key === "Escape" && selectedId) onSelect(null);
			}}
		>
			<ReactFlow<CanvasNode, CanvasEdge>
				aria-label={t("drawing.canvas", { repo }, lang)}
				nodes={nodes}
				edges={edges}
				nodeTypes={NODE_TYPES}
				edgeTypes={EDGE_TYPES}
				forceColorMode={theme}
				onNodesChange={onNodesChange}
				onNodeClick={(_, node) => onSelect(node.id)}
				onPaneClick={() => onSelect(null)}
				fitView
				fitViewOptions={fitViewOptions}
				minZoom={minZoom}
				maxZoom={MAX_ZOOM}
				nodesDraggable={false}
				nodesConnectable={false}
				edgesFocusable={false}
				elementsSelectable
				// Focus is drawn in ink, not by stacking: edges, labels and cards keep the DOM order, so a label breaks its
				// line and never covers a card.
				elevateNodesOnSelect={false}
				elevateEdgesOnSelect={false}
				selectNodesOnDrag={false}
				zoomOnDoubleClick={false}
				// Space belongs to the tour (V1-05: play and pause); dragging pans the drawing.
				panActivationKeyCode={null}
				// Bottom-center is clear at every width: the zoom controls and the tour panel sit in the bottom corners.
				attributionPosition="bottom-center"
			>
				<ArrowMarkers />
				<Background id="grid-minor" className="rc-grid-minor" variant={BackgroundVariant.Lines} gap={24} />
				<Background id="grid-major" className="rc-grid-major" variant={BackgroundVariant.Lines} gap={120} />
				{!controlsHidden && <CanvasControls lang={lang} fitViewOptions={fitViewOptions} className={controlsClassName} minZoom={minZoom} side={controlsSide} />}
			</ReactFlow>
		</div>
	);
}

const CONTROL =
	"relative grid place-items-center rounded-xs border border-control-border bg-sheet text-ink-1 transition-[background-color] hover:bg-paper disabled:text-ink-3";

/**
 * Railway-style column of small square controls, pinned to the canvas edge so nothing pushes them (6.6, V1-03). Below
 * 768px it is a row of 44px buttons in a bottom corner, so it never sits over the cards on the left edge.
 */
function CanvasControls({ lang, fitViewOptions, className, minZoom, side }: { lang: Lang; fitViewOptions: FitViewOptions; className: string; minZoom: number; side: "left" | "right" }) {
	const flow = useReactFlow();
	const narrow = useNarrow();
	const zoom = useViewportStore((store) => store.transform[2]);
	const reduced = typeof window !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
	const duration = reduced ? 0 : 240;
	const button = `${CONTROL} ${narrow ? "size-11" : "size-8 after:absolute after:-inset-1.5"}`;
	const tip = narrow ? "top" : "right";
	return (
		<Panel position={narrow ? `bottom-${side}` : "bottom-left"} className={`!m-4 flex ${narrow ? "gap-2" : "flex-col gap-3"} ${className}`}>
			<Tooltip label={t("drawing.zoomIn", {}, lang)} side={tip}>
				<button type="button" aria-label={t("drawing.zoomIn", {}, lang)} disabled={zoom >= MAX_ZOOM} onClick={() => void flow.zoomIn({ duration })} className={button}>
					<Plus aria-hidden className="size-4" />
				</button>
			</Tooltip>
			<Tooltip label={t("drawing.zoomOut", {}, lang)} side={tip}>
				<button type="button" aria-label={t("drawing.zoomOut", {}, lang)} disabled={zoom <= minZoom} onClick={() => void flow.zoomOut({ duration })} className={button}>
					<Minus aria-hidden className="size-4" />
				</button>
			</Tooltip>
			<Tooltip label={t("drawing.fitView", {}, lang)} side={tip}>
				<button type="button" aria-label={t("drawing.fitView", {}, lang)} onClick={() => void flow.fitView({ ...fitViewOptions, duration })} className={button}>
					<Maximize aria-hidden className="size-4" />
				</button>
			</Tooltip>
		</Panel>
	);
}
