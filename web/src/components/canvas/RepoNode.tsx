import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { Check } from "lucide-react";
import type { RepoNodeData } from "../../lib/graph";
import { t, type Lang } from "../../lib/i18n";

export type CanvasNodeData = RepoNodeData & { lang: Lang; dim: boolean };
export type CanvasNode = Node<CanvasNodeData, "repo">;

// Handles only anchor the left-to-right edges; nothing on the drawing is connectable.
const HANDLE = "!size-1 !min-h-0 !min-w-0 !border-0 !opacity-0";

/**
 * TechStack 6.6 node card: a fixed 240x88 sheet, so the four languages never change the layout. A dimmed node is a
 * dashed construction outline with ink-3 text, not a faded card.
 */
export function RepoNode({ data, selected }: NodeProps<CanvasNode>) {
	const { node, badges, lang, dim } = data;
	const files = node.files.length === 1 ? t("drawing.filesOne", {}, lang) : t("drawing.files", { n: node.files.length }, lang);
	return (
		<div
			className={`relative flex h-[88px] w-[240px] flex-col rounded-xs border-[1.25px] px-3 pt-2 transition-[border-color,background-color,color] duration-150 ${
				dim ? "border-dashed border-construction bg-transparent text-ink-3" : "border-node-border bg-sheet text-ink-1"
			} ${selected ? "shadow-[0_0_0_1px_var(--ink-1)] dark:border-ink-1" : ""}`}
		>
			<Handle type="target" position={Position.Left} isConnectable={false} className={HANDLE} />
			<div className="flex h-4 items-center justify-between font-mono text-11 tabular-nums">
				<span className={`rounded-xs border px-1 leading-[14px] tracking-label ${dim ? "border-construction" : "border-hairline text-ink-2"}`}>{t(`drawing.kind.${node.kind}`, {}, lang)}</span>
				<span className="text-ink-3">{files}</span>
			</div>
			<p className="mt-2 line-clamp-2 text-14 leading-5 font-medium [overflow-wrap:anywhere]">{node.label}</p>
			{badges && (badges.risks > 0 || badges.highlights > 0) && (
				// Auditor's marks hang on the top-right corner, outside the card's text (6.6). Only once map and audit both exist.
				<div className="absolute -top-2.5 right-2 flex gap-1 font-mono text-11 leading-4 tabular-nums" aria-label={`${t("drawing.risks", { n: badges.risks }, lang)}, ${t("drawing.highlights", { n: badges.highlights }, lang)}`}>
					{badges.risks > 0 && <span className="grid h-[18px] min-w-[18px] place-items-center rounded-full border border-pen-auditor bg-sheet px-1 text-pen-auditor">{badges.risks}</span>}
					{badges.highlights > 0 && (
						<span className="flex h-[18px] items-center gap-0.5 rounded-xs border border-approve-green bg-sheet px-1 text-approve-green">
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
