import { useViewport } from "@xyflow/react";
import { useLayoutEffect, useRef, useState } from "react";
import { NODE_HEIGHT, NODE_WIDTH, type RepoGraph } from "../../lib/graph";
import { TOUR_LENGTH } from "../../lib/tour";

const R = 14; // a 28px detail index circle (6.6)
const GAP = 12; // the frame's margin around the focus group
const OFFSET = 30; // how far the circle sits off the frame's corner, on the diagonal
const CLEAR = R + 6;

type Corner = [horizontal: -1 | 1, vertical: -1 | 1];
// Top-right first, as on a drawing; then whichever corner keeps the circle on the canvas and clear of every panel.
const CORNERS: readonly Corner[] = [
	[1, -1],
	[-1, -1],
	[1, 1],
	[-1, 1],
];

/**
 * The drafting detail callout for a tour step: a dashed frame around the focus group, a leader to a 28px circle with
 * the step number over the line and the step count under it. It is drawn in screen space from the live viewport, so it
 * follows the camera at one size, and it moves to another corner when a panel (`[data-overlay]`) would cover it.
 * When no corner is free (375px, where the frame spans the canvas) only the frame is drawn: the tour panel right
 * below already shows the step as "n / 5" with its index circles, and no card gets covered.
 */
export function DetailCallout({ graph, nodeIds, step }: { graph: RepoGraph; nodeIds: readonly string[]; step: number }) {
	const { x, y, zoom } = useViewport();
	const svg = useRef<SVGSVGElement>(null);
	const [corner, setCorner] = useState<number>(0);
	const nodes = graph.nodes.filter((node) => nodeIds.includes(node.id));
	const frame = nodes.length
		? {
				left: Math.min(...nodes.map((node) => node.position.x)) * zoom + x - GAP,
				top: Math.min(...nodes.map((node) => node.position.y)) * zoom + y - GAP,
				right: Math.max(...nodes.map((node) => node.position.x + NODE_WIDTH)) * zoom + x + GAP,
				bottom: Math.max(...nodes.map((node) => node.position.y + NODE_HEIGHT)) * zoom + y + GAP,
			}
		: null;
	const place = ([h, v]: Corner) => {
		const cornerX = h > 0 ? frame!.right : frame!.left;
		const cornerY = v > 0 ? frame!.bottom : frame!.top;
		return { cornerX, cornerY, cx: cornerX + h * OFFSET, cy: cornerY + v * OFFSET };
	};

	useLayoutEffect(() => {
		const element = svg.current;
		if (!element || !frame) return;
		const origin = element.getBoundingClientRect();
		const panels = Array.from(document.querySelectorAll("[data-overlay] > *"), (panel) => panel.getBoundingClientRect()).filter((rect) => rect.width && rect.height);
		const fits = (index: number) => {
			const { cx, cy } = place(CORNERS[index]);
			const left = origin.left + cx - CLEAR;
			const top = origin.top + cy - CLEAR;
			const right = origin.left + cx + CLEAR;
			const bottom = origin.top + cy + CLEAR;
			const onCanvas = left >= origin.left && top >= origin.top && right <= origin.right && bottom <= origin.bottom;
			return onCanvas && panels.every((rect) => right <= rect.left || left >= rect.right || bottom <= rect.top || top >= rect.bottom);
		};
		const next = CORNERS.findIndex((_, index) => fits(index));
		setCorner((previous) => (next === previous ? previous : next));
	});

	if (!frame) return null;
	const balloon = corner === -1 ? null : place(CORNERS[corner]);

	return (
		<svg ref={svg} aria-hidden className="pointer-events-none absolute inset-0 size-full overflow-visible">
			<rect x={frame.left} y={frame.top} width={frame.right - frame.left} height={frame.bottom - frame.top} fill="none" className="stroke-ink-2" strokeWidth={1} strokeDasharray="6 4" />
			{balloon && (
				<>
					{/* The leader runs from the frame's corner to the circle's edge, along the diagonal. */}
					<line x1={balloon.cornerX} y1={balloon.cornerY} x2={balloon.cx - Math.sign(balloon.cx - balloon.cornerX) * R * Math.SQRT1_2} y2={balloon.cy - Math.sign(balloon.cy - balloon.cornerY) * R * Math.SQRT1_2} className="stroke-ink-2" strokeWidth={1} />
					<circle cx={balloon.cx} cy={balloon.cy} r={R} className="fill-sheet stroke-ink-1" strokeWidth={1.25} />
					<line x1={balloon.cx - R} y1={balloon.cy} x2={balloon.cx + R} y2={balloon.cy} className="stroke-ink-1" strokeWidth={1} />
					<text x={balloon.cx} y={balloon.cy - 3.5} textAnchor="middle" className="fill-ink-1 font-mono text-[10px] font-medium">
						{step}
					</text>
					<text x={balloon.cx} y={balloon.cy + 10.5} textAnchor="middle" className="fill-ink-2 font-mono text-[10px]">
						{TOUR_LENGTH}
					</text>
				</>
			)}
		</svg>
	);
}
