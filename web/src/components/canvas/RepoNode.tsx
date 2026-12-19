import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { Check, PanelRightOpen, TriangleAlert } from "lucide-react";
import { useState, type CSSProperties } from "react";
import type { RepoNodeData } from "../../lib/graph";
import { t, type Lang } from "../../lib/i18n";
import type { RiskSeverity } from "../revisions/numbering";

/**
 * `marks` are the △ numbers of the risks on this node; they draw its revision cloud (6.6). `riskSeverity` carries the
 * highest audit risk severity on this node so high-risk modules stand out clearly at any zoom. `live`: a live run is on
 * screen and motion is allowed (P7). `cloudsAt`: when the drawing's clouds start (`performance.now()` time), or `null`
 * if they first appeared outside a live run.
 */
export type CanvasNodeData = RepoNodeData & {
	lang: Lang;
	dim: boolean;
	marks: number[] | null;
	riskSeverity: RiskSeverity | null;
	live: boolean;
	cloudsAt: number | null;
};
export type CanvasNode = Node<CanvasNodeData, "repo">;

// Handles only anchor the left-to-right edges; nothing on the drawing is connectable.
const HANDLE = "!size-1 !min-h-0 !min-w-0 !border-0 !opacity-0";

// A revision cloud: half-circle scallops along a rectangle, traced clockwise so every arc bulges outward.
const CLOUD_PAD = 10;
function cloudPath(width: number, height: number, scallop: number): string {
	const across = Math.max(2, Math.round(width / scallop));
	const down = Math.max(2, Math.round(height / scallop));
	const dx = width / across;
	const dy = height / down;
	const run = (count: number, x: number, y: number, r: number) => ` a${r},${r} 0 0 1 ${x},${y}`.repeat(count);
	return `M0,0${run(across, dx, 0, dx / 2)}${run(down, 0, dy, dy / 2)}${run(across, -dx, 0, dx / 2)}${run(down, 0, -dy, dy / 2)}Z`;
}
const SCALLOP = 20;
const CLOUD = cloudPath(240 + CLOUD_PAD * 2, 88 + CLOUD_PAD * 2, SCALLOP);
// How far a cloud reaches past its card, in flow px: its scallops, and above them the △ tags at -top-7.
const CLOUD_OUT = CLOUD_PAD + 1 + SCALLOP / 2;
export const CLOUD_REACH = { top: 28, right: CLOUD_OUT, bottom: CLOUD_OUT, left: CLOUD_OUT };
const CLOUD_MS = 480;
const CLOUD_STAGGER = 180;

/**
 * The red revision cloud and its △ tags. Clouds that appear in a live run (P7) are drawn once, scallop by scallop,
 * after the edges are inked and one after another in revision-table order, and the tags come in when the pen closes
 * a cloud. Like the edges, a cloud follows the drawing's clock: mounted again later, or in a replay, it is simply there.
 */
function RevisionCloud({ marks, dim, highRisk, live, cloudsAt }: { marks: number[]; dim: boolean; highRisk: boolean; live: boolean; cloudsAt: number | null }) {
	const [delay] = useState(() => {
		if (!live || cloudsAt === null) return null;
		const start = cloudsAt + (marks[0] - 1) * CLOUD_STAGGER;
		const now = performance.now();
		return now < start + CLOUD_MS ? start - now : null;
	});
	const [drawing, setDrawing] = useState(delay !== null);
	if (drawing && !live) setDrawing(false);
	return (
		<>
			<svg aria-hidden className="pointer-events-none absolute overflow-visible" style={{ left: -CLOUD_PAD - 1, top: -CLOUD_PAD - 1 }} width={240 + CLOUD_PAD * 2} height={88 + CLOUD_PAD * 2}>
				<path
					d={CLOUD}
					fill="none"
					className={`${dim ? "stroke-construction" : "stroke-pen-auditor"} ${drawing ? "rc-draw" : ""}`}
					strokeWidth={highRisk && !dim ? 1.75 : 1.25}
					vectorEffect="non-scaling-stroke"
					pathLength={drawing ? 1 : undefined}
					onAnimationEnd={() => setDrawing(false)}
					style={drawing ? ({ "--rc-draw-ms": `${CLOUD_MS}ms`, "--rc-draw-delay": `${delay}ms` } as CSSProperties) : undefined}
				/>
			</svg>
			<span
				className={`absolute -top-7 -left-2 bg-paper px-0.5 font-mono text-11 leading-4 tabular-nums ${dim ? "text-construction" : "text-pen-auditor"} ${highRisk && !dim ? "font-semibold" : ""} ${delay !== null ? "rc-appear" : ""}`}
				style={delay !== null ? ({ "--rc-draw-delay": `${delay + CLOUD_MS}ms` } as CSSProperties) : undefined}
			>
				{marks.map((mark) => `△${mark}`).join(" ")}
			</span>
		</>
	);
}

/**
 * TechStack 6.6 node card: a fixed 240x88 sheet, so the four languages never change the layout. High-risk nodes get a
 * prominent red outline, outer ring and filled badge so they remain unmistakable at 0.4-0.9x zoom in both themes. A
 * dimmed node is a dashed construction outline with ink-3 text, not a faded card. Hovered, the sheet turns to paper
 * (and its dark outline lightens); hovered or keyboard-focused, a drawer icon shows by the file count: a click opens
 * the module's files and excerpts.
 */
export function RepoNode({ data, selected }: NodeProps<CanvasNode>) {
	const { node, badges, lang, dim, marks, riskSeverity, live, cloudsAt } = data;
	const highRisk = riskSeverity === "high";
	const files = node.files.length === 1 ? t("drawing.filesOne", {}, lang) : t("drawing.files", { n: node.files.length }, lang);
	const surface = dim
		? highRisk
			? "border-[2px] border-dashed border-pen-auditor/55 bg-transparent text-ink-3 hover:border-pen-auditor"
			: "border-[1.25px] border-dashed border-construction bg-transparent text-ink-3 hover:border-ink-3"
		: highRisk
			? "border-[2.5px] border-pen-auditor bg-[var(--risk-high-tint)] text-ink-1 shadow-[0_0_0_4px_var(--risk-high-ring)] hover:bg-paper hover:shadow-[0_0_0_5px_var(--risk-high-ring)]"
			: "border-[1.25px] border-node-border bg-sheet text-ink-1 hover:bg-paper dark:hover:border-ink-1";
	const selectedRing = selected
		? highRisk && !dim
			? "shadow-[0_0_0_2px_var(--paper),0_0_0_4px_var(--ink-1)] hover:shadow-[0_0_0_2px_var(--paper),0_0_0_4px_var(--ink-1)]"
			: "shadow-[0_0_0_1px_var(--ink-1)] dark:border-ink-1"
		: "";
	const badgeLabel = [
		...(highRisk ? [t("drawing.highRisk", {}, lang)] : []),
		t("drawing.risks", { n: badges?.risks ?? 0 }, lang),
		t("drawing.highlights", { n: badges?.highlights ?? 0 }, lang),
	].join(", ");
	return (
		<div
			data-risk-severity={riskSeverity ?? "none"}
			className={`group relative flex h-[88px] w-[240px] flex-col rounded-xs px-3 pt-2 transition-[border-color,background-color,color,box-shadow] duration-150 motion-reduce:transition-none ${surface} ${selectedRing}`}
		>
			<Handle type="target" position={Position.Left} isConnectable={false} className={HANDLE} />
			{marks && <RevisionCloud marks={marks} dim={dim} highRisk={highRisk} live={live} cloudsAt={cloudsAt} />}
			{/* Below 768px a fitted drawing is small on screen: the role and the title are set larger in the same 240x88 card. */}
			<div className="flex h-4 items-center justify-between font-mono text-11 tabular-nums max-md:text-12">
				<span className={`rounded-xs border px-1 leading-[14px] tracking-label ${dim ? "border-construction" : "border-hairline text-ink-2"}`}>{t(`drawing.kind.${node.kind}`, {}, lang)}</span>
				<span className="flex items-center gap-1 text-ink-3 transition-colors duration-150 group-hover:text-ink-1 in-focus-visible:text-ink-1">
					{files}
					<PanelRightOpen aria-hidden className="size-3 opacity-0 transition-opacity duration-150 group-hover:opacity-100 in-focus-visible:opacity-100" />
				</span>
			</div>
			<p className="mt-2 line-clamp-2 text-14 leading-5 font-medium [overflow-wrap:anywhere] max-md:text-20 max-md:leading-6">{node.label}</p>
			{badges && (badges.risks > 0 || badges.highlights > 0) && (
				// Auditor's marks hang on the top-right corner, clear of the file count and title (6.6). Only once map and audit both exist.
				<div className="absolute -top-3.5 right-2 flex items-center gap-1 font-mono text-11 leading-4 tabular-nums" aria-label={badgeLabel}>
					{badges.risks > 0 &&
						(highRisk ? (
							<span
								data-risk-badge="high"
								title={t("drawing.highRisk", {}, lang)}
								className="inline-flex h-[22px] min-w-[22px] items-center justify-center gap-0.5 rounded-full border-[1.5px] border-pen-auditor bg-pen-auditor px-1.5 text-12 font-semibold text-[var(--risk-high-badge-ink)] shadow-[0_0_0_2px_var(--paper)]"
							>
								<TriangleAlert aria-hidden className="size-3 shrink-0" strokeWidth={2.5} />
								{badges.risks}
							</span>
						) : (
							<span
								data-risk-badge={riskSeverity ?? "low"}
								className="inline-flex h-5 min-w-5 items-center justify-center rounded-full border-[1.5px] border-pen-auditor bg-sheet px-1.5 text-11 font-semibold text-pen-auditor shadow-[0_0_0_1px_var(--paper)]"
							>
								{badges.risks}
							</span>
						))}
					{badges.highlights > 0 && (
						<span className="flex h-5 items-center gap-0.5 rounded-xs border border-approve-green bg-sheet px-1 text-11 text-approve-green">
							<Check aria-hidden className="size-2.5" strokeWidth={3} />
							{badges.highlights}
						</span>
					)}
				</div>
			)}
			<Handle type="source" position={Position.Right} isConnectable={false} className={HANDLE} />
		</div>
	);
}
