import { BaseEdge, EdgeLabelRenderer, getBezierPath, useViewportStore, type Edge, type EdgeProps } from "@xyflow/react";
import { useState, type CSSProperties } from "react";
import { NODE_WIDTH, type RepoEdgeData } from "../../lib/graph";

export type EdgeState = "normal" | "focus" | "dim";
/**
 * `slot` stacks the labels of edges that join the same two nodes, which would otherwise share one midpoint. `live`:
 * a live run is on screen and motion is allowed (P7). `inkAt`: when this edge's stroke starts in the drawing's one
 * inking (`performance.now()` time), or `null` if the drawing first appeared in a replay.
 */
export type CanvasEdge = Edge<RepoEdgeData & { state: EdgeState; slot: number; live: boolean; inkAt: number | null }, "repo">;

const STROKE: Record<EdgeState, string> = { normal: "var(--edge)", focus: "var(--ink-1)", dim: "var(--construction)" };
// Level of detail: labels appear at their own size from 90% zoom up, where they are readable and have room.
// At fit zoom (about 0.5) a hub's dozen labels would only be noise; focus shows its edges in ink instead.
const LABEL_ZOOM = 0.9;
// v2 ink dots (6.6): one per edge, three on a focus edge, none on construction lines; about 80 drawing units a second.
const DOTS: Record<EdgeState, number> = { normal: 1, focus: 3, dim: 0 };
const DOT_SPEED = 80;
/** One edge's stroke in the first inking. */
export const EDGE_INK_MS = 360;
// The clear space between two ranks: graph.ts lays the cards out left to right with `ranksep: 120`, every rank one
// column of 240-wide cards, so gaps repeat every 360 units. A label 104 wide in the middle of a gap clears both columns.
const RANK_GAP = 120;
const LABEL_WIDTH = RANK_GAP - 16;

/**
 * Where an edge's label goes: the point of its curve nearest the middle that lies at the center of a gap between two
 * ranks, so no card can cover it, whichever ranks the edge spans and in whichever direction it runs. Reads the cubic
 * Bézier from the path React Flow drew; `sourceX` is the source card's right side (its handle sticks out 2 units).
 */
export function labelPoint(path: string, sourceX: number): [number, number] | null {
	const n = path.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/gi)?.map(Number);
	if (!n || n.length < 8) return null;
	const [x0, y0, x1, y1, x2, y2, x3, y3] = n;
	const center = sourceX - 2 + RANK_GAP / 2;
	const period = NODE_WIDTH + RANK_GAP;
	let best: { t: number; x: number; y: number } | null = null;
	for (let step = 0; step <= 400; step += 1) {
		const t = step / 400;
		const u = 1 - t;
		const x = u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3;
		const off = x - center - Math.round((x - center) / period) * period;
		if (Math.abs(off) > 3) continue;
		if (!best || Math.abs(t - 0.5) < Math.abs(best.t - 0.5)) best = { t, x: x - off, y: u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3 };
	}
	return best && [best.x, best.y];
}

/**
 * Ink line with a narrow solid arrowhead; its label sits on paper and breaks the line (6.6). The pen width holds at any zoom.
 * Only in a live run (P7, never with reduced motion): an edge is inked once along its length during the drawing's first
 * inking and gets its arrowhead when the pen arrives, and ink dots then run along it toward the dependency. The stroke
 * follows the drawing's clock, not the edge's mount: an edge mounted again mid-stroke picks it up where it is, one
 * mounted after it (or in a replay, or already on screen when a run goes live) is simply there.
 */
export function RepoEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, label }: EdgeProps<CanvasEdge>) {
	const state = data?.state ?? "normal";
	const live = data?.live ?? false;
	const inkAt = data?.inkAt ?? null;
	// Fixed at mount: a delay that moved with every render would shift a running animation.
	const [delay] = useState(() => {
		const now = performance.now();
		return live && inkAt !== null && now < inkAt + EDGE_INK_MS ? inkAt - now : null;
	});
	const [drawing, setDrawing] = useState(delay !== null);
	// Motion turned off mid-stroke (reduced motion, or the page left the live run): the line is simply there.
	if (drawing && !live) setDrawing(false);
	// A boolean slice: panning and zooming re-render an edge only when it crosses the threshold.
	const readable = useViewportStore((store) => store.transform[2] >= LABEL_ZOOM);
	// Curves, not orthogonal steps: with up to 24 edges, shared horizontal runs make step routing unreadable.
	const [path, labelX, labelY] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition });
	const showLabel = Boolean(label) && readable && state !== "dim";
	const dots = live && !drawing ? DOTS[state] : 0;
	// The same pace on short and long edges: the chord stands in for the curve's length.
	const seconds = Math.max(2, Math.hypot(targetX - sourceX, targetY - sourceY) / DOT_SPEED);
	return (
		<>
			<BaseEdge
				id={id}
				path={path}
				markerEnd={drawing ? undefined : `url(#rc-arrow-${state})`}
				pathLength={drawing ? 1 : undefined}
				className={drawing ? "rc-draw" : undefined}
				onAnimationEnd={() => setDrawing(false)}
				style={{ stroke: STROKE[state], strokeWidth: state === "focus" ? 1.5 : 1.25, vectorEffect: "non-scaling-stroke", ...(drawing && ({ "--rc-draw-ms": `${EDGE_INK_MS}ms`, "--rc-draw-delay": `${delay}ms` } as CSSProperties)) }}
			/>
			{Array.from({ length: dots }, (_, index) => (
				<path
					key={index}
					d="M0,0 h0.01"
					className="rc-flow"
					style={{ offsetPath: `path("${path}")`, animationDuration: `${seconds}s`, animationDelay: `${(-seconds * index) / dots}s` }}
				/>
			))}
			{showLabel && <EdgeLabel at={labelPoint(path, sourceX) ?? [labelX, labelY]} slot={data?.slot ?? 0} text={String(label)} />}
		</>
	);
}

/**
 * Paper behind the text breaks the line. Edges, then labels, then cards: the DOM order keeps labels under cards, so a
 * label sits in the middle of a gap between ranks (`labelPoint`) and is at most 104 wide, 8 clear of either column.
 * Longer text wraps to a second line, then ends in an ellipsis and shows whole on hover. Labels of edges between the
 * same two cards stack two lines apart. Dragging a label still pans the drawing.
 */
function EdgeLabel({ at: [x, y], slot, text }: { at: [number, number]; slot: number; text: string }) {
	return (
		<EdgeLabelRenderer>
			<div
				title={text}
				style={{ transform: `translate(${x}px, ${y}px) translate(-50%, -50%) translateY(${slot * 34}px)`, maxWidth: LABEL_WIDTH }}
				className="nodrag pointer-events-auto absolute line-clamp-2 bg-paper px-1 text-center font-mono text-11 leading-4 text-ink-2 [overflow-wrap:break-word]"
			>
				{text}
			</div>
		</EdgeLabelRenderer>
	);
}

/** The three arrowheads, colored by CSS so they follow the theme; the edge picks one by state. */
export function ArrowMarkers() {
	return (
		<svg aria-hidden className="absolute size-0">
			<defs>
				{(Object.keys(STROKE) as EdgeState[]).map((state) => (
					<marker key={state} id={`rc-arrow-${state}`} viewBox="0 0 12 8" refX="12" refY="4" markerWidth="12" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
						<path d="M0,0.6 L12,4 L0,7.4 Z" style={{ fill: STROKE[state] }} />
					</marker>
				))}
			</defs>
		</svg>
	);
}
