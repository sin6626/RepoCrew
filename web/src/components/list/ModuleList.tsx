import { Check, List, Map as MapIcon } from "lucide-react";
import { useEffect, useMemo, useRef, type ReactNode } from "react";
import type { RepoGraph } from "../../lib/graph";
import { t, type Lang } from "../../lib/i18n";
import type { PinnedRepo } from "../../lib/links";
import { AgentText } from "../AgentText";
import type { Focus } from "../canvas/DrawingCanvas";
import { FileChip } from "../drawer/FileChip";

export type DrawingView = "map" | "list";

const MAX_INLINE_FILES = 3;

const SEGMENT =
	"flex h-11 min-w-20 items-center justify-center gap-2 px-3 text-14 transition-[background-color] not-first:border-l not-first:border-control-border disabled:text-ink-3";

/**
 * Below 768px: the drawing as a map or as a list, one tap apart. Two 44px segments under the page header; the map
 * stays the first view. The list needs the drawing, so it waits for it.
 */
export function ViewSwitch({ view, onChange, modules, lang }: { view: DrawingView; onChange: (view: DrawingView) => void; modules: number | null; lang: Lang }) {
	return (
		<div className="flex h-14 shrink-0 items-center gap-3 bg-paper px-4 shadow-[inset_0_-1px_0_var(--hairline)]">
			<div role="group" aria-label={t("view.label", {}, lang)} className="flex overflow-hidden rounded-xs border border-control-border bg-sheet">
				{(["map", "list"] as const).map((option) => (
					<button
						key={option}
						type="button"
						aria-pressed={view === option}
						disabled={option === "list" && modules === null}
						onClick={() => onChange(option)}
						className={`${SEGMENT} ${view === option ? "bg-ink-1 font-medium text-paper" : "text-ink-1 hover:bg-paper disabled:hover:bg-sheet"}`}
					>
						{option === "map" ? <MapIcon aria-hidden className="size-4 shrink-0" /> : <List aria-hidden className="size-4 shrink-0" />}
						{t(`view.${option}`, {}, lang)}
					</button>
				))}
			</div>
			{modules !== null && <span className="ml-auto font-mono text-12 text-ink-3 tabular-nums">{modules === 1 ? t("list.countOne", {}, lang) : t("list.count", { n: modules }, lang)}</span>}
		</div>
	);
}

/**
 * The drawing as a vertical schedule of its modules, in drawing order (left to right, then top to bottom), for reading
 * on a phone. Each card has the module's role and layer, Architect's summary, its file count, inline key file chips,
 * Auditor's marks and its links up- and downstream; a tap opens the node drawer. The picked node, or else the tour
 * step's modules, are outlined in ink, the rest dashed as on the map, and scrolled into view: the whole group when it
 * fits, else from its first card (smoothly unless motion is reduced). It scrolls again when the room changes, as the
 * tour panel or sheet opens. `header` holds the page's notices, which sit above the list instead of floating over it.
 * The list ends `bottom` px above the canvas's bottom edge, over the panels there (title block, tour panel, bottom
 * sheet), so no card runs under them.
 */
export function ModuleList({
	graph,
	marks,
	focus,
	selectedId,
	repo,
	pinnedRepo = null,
	lang,
	header,
	bottom,
	onSelect,
	onSelectFile,
}: {
	graph: RepoGraph;
	marks: Map<string, number[]> | null;
	focus: Focus | null;
	selectedId: string | null;
	repo: string;
	pinnedRepo?: PinnedRepo | null;
	lang: Lang;
	header: ReactNode;
	bottom: number;
	onSelect: (nodeId: string) => void;
	onSelectFile?: (nodeId: string, filePath: string) => void;
}) {
	const rows = useMemo(() => {
		return [...graph.nodes]
			.sort((a, b) => a.position.x - b.position.x || a.position.y - b.position.y)
			.map((node) => {
				const near = graph.neighborhood(node.id);
				return { id: node.id, node: node.data.node, badges: node.data.badges, layer: graph.layerOf(node.id), up: near.upstream.length, down: near.downstream.length };
			});
	}, [graph]);
	const group = (selectedId ? [selectedId] : rows.filter((row) => focus?.nodeIds.has(row.id)).map((row) => row.id)).join(" ");
	const scroller = useRef<HTMLDivElement>(null);
	const cards = useRef(new Map<string, HTMLElement>());
	useEffect(() => {
		const box = scroller.current;
		const shown = group ? group.split(" ").flatMap((id) => cards.current.get(id) ?? []) : [];
		if (!box || !shown.length) return;
		const origin = box.getBoundingClientRect().top - box.scrollTop;
		const top = Math.min(...shown.map((card) => card.getBoundingClientRect().top)) - origin - 16;
		const end = Math.max(...shown.map((card) => card.getBoundingClientRect().bottom)) - origin + 16;
		let next = box.scrollTop;
		if (end - top > box.clientHeight || top < next) next = top;
		else if (end > next + box.clientHeight) next = end - box.clientHeight;
		if (Math.round(next) === Math.round(box.scrollTop)) return;
		box.scrollTo({ top: next, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
	}, [group, bottom]);

	return (
		<div ref={scroller} className="absolute inset-x-0 top-0 overflow-y-auto overscroll-contain bg-paper" style={{ bottom }}>
			<div className="flex flex-col items-start gap-2 p-4">
				{header}
				<ol aria-label={t("drawing.canvas", { repo }, lang)} className="flex w-full flex-col gap-2">
					{rows.map(({ id, node, badges, layer, up, down }) => {
						const selected = id === selectedId;
						const inFocus = focus?.nodeIds.has(id) ?? false;
						const risks = marks?.get(id) ?? [];
						const highlights = badges?.highlights ?? 0;
						const visibleFiles = node.files.slice(0, MAX_INLINE_FILES);
						const overflow = node.files.length - visibleFiles.length;
						return (
							<li
								key={id}
								ref={(element) => {
									if (element) cards.current.set(id, element);
									else cards.current.delete(id);
								}}
							>
								<div
									className={`flex min-h-14 w-full flex-col overflow-hidden rounded-xs border-[1.25px] bg-sheet transition-[background-color,border-color] ${
										selected ? "border-ink-1 shadow-[0_0_0_1px_var(--ink-1)]" : inFocus ? "border-ink-1" : focus ? "border-dashed border-construction" : "border-node-border"
									}`}
								>
									<button
										type="button"
										aria-haspopup="dialog"
										aria-current={selected || undefined}
										onClick={() => onSelect(id)}
										className="flex w-full flex-col gap-1 px-4 py-3 text-left transition-[background-color] hover:bg-paper active:bg-paper"
									>
										<span className="flex min-h-5 items-center gap-2 font-mono text-12 tabular-nums">
											<span className="rounded-xs border border-hairline px-1 leading-4 tracking-label text-ink-2">{t(`drawing.kind.${node.kind}`, {}, lang)}</span>
											<span className="text-ink-3">{t("list.layer", { n: layer }, lang)}</span>
											{(risks.length > 0 || highlights > 0) && (
												<span className="ml-auto flex items-center gap-2" aria-label={`${t("drawing.risks", { n: risks.length }, lang)}, ${t("drawing.highlights", { n: highlights }, lang)}`}>
													{risks.length > 0 && <span className="text-pen-auditor">{risks.map((mark) => `△${mark}`).join(" ")}</span>}
													{highlights > 0 && (
														<span className="flex items-center gap-0.5 text-approve-green">
															<Check aria-hidden className="size-3" strokeWidth={3} />
															{highlights}
														</span>
													)}
												</span>
											)}
										</span>
										<span className="text-16 leading-6 font-semibold text-ink-1 [overflow-wrap:anywhere]">{node.label}</span>
										<AgentText text={node.summary} className="line-clamp-3 text-14 leading-5 text-ink-2" />
										<span className="flex flex-wrap gap-x-3 font-mono text-12 text-ink-3 tabular-nums">
											<span>{node.files.length === 1 ? t("drawing.filesOne", {}, lang) : t("drawing.files", { n: node.files.length }, lang)}</span>
											<span>{t("list.links", { up, down }, lang)}</span>
										</span>
									</button>
									{visibleFiles.length > 0 && (
										<ul className="flex flex-wrap items-center gap-1.5 border-t border-hairline px-4 py-2.5">
											{visibleFiles.map((file) => (
												<li key={file.path} className="max-w-full">
													<FileChip file={file} repo={pinnedRepo} lang={lang} onInspect={(path) => (onSelectFile ? onSelectFile(id, path) : onSelect(id))} />
												</li>
											))}
											{overflow > 0 && (
												<li className="shrink-0">
													<button
														type="button"
														aria-label={t("list.moreFilesLabel", { n: overflow, name: node.label }, lang)}
														onClick={() => onSelect(id)}
														className="inline-flex items-center rounded-xs border border-hairline bg-paper px-2 py-1 font-mono text-12 text-ink-2 tabular-nums transition-[background-color,color] hover:bg-sheet hover:text-ink-1 max-sm:min-h-8"
													>
														{t("list.moreFiles", { n: overflow }, lang)}
													</button>
												</li>
											)}
										</ul>
									)}
								</div>
							</li>
						);
					})}
				</ol>
			</div>
		</div>
	);
}
