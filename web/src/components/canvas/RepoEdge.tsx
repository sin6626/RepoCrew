import { BaseEdge, EdgeLabelRenderer, getBezierPath, useViewportStore, type Edge, type EdgeProps } from "@xyflow/react";
import { useState, type CSSProperties } from "react";
import type { RepoEdgeData } from "../../lib/graph";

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
			{showLabel && <EdgeLabel x={labelX} y={labelY} slot={data?.slot ?? 0} text={String(label)} />}
		</>
	);
}

/** Paper behind the text breaks the line. Edges, then labels, then cards: the DOM order keeps labels under cards. */
function EdgeLabel({ x, y, slot, text }: { x: number; y: number; slot: number; text: string }) {
	return (
		<EdgeLabelRenderer>
			<div
				style={{ transform: `translate(${x}px, ${y}px) translate(-50%, -50%) translateY(${slot * 18}px)` }}
				className="nodrag nopan pointer-events-none absolute max-w-[180px] truncate bg-paper px-1 font-mono text-11 leading-4 text-ink-2"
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
