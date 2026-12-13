import { ArrowUpRight, Check, ChevronUp, Triangle } from "lucide-react";
import { useEffect, useState } from "react";
import { actionKey, recoveryFor } from "../../lib/errors";
import { t, type Lang } from "../../lib/i18n";
import { fileUrl, lineAnchor, type PinnedRepo } from "../../lib/links";
import type { RepoRun } from "../../lib/run";
import { AgentText } from "../AgentText";
import { useEdgeFade } from "../ui/use-edge-fade";
import type { Revision } from "./numbering";

const BUSY = ["resolving", "scouting", "analyzing", "localizing"];

/**
 * REVISIONS, top-right, as wide as the title block (6.6). Shown whenever an audit exists, also when Architect failed
 * (PRD 5.7). A failed Auditor shows why, with **Retry** fixed at the right of the header. Findings without nodes only
 * appear here. Titles open the node's detail drawer; evidence links are built from paths only (P2, PRD 8.4).
 */
export function Revisions({
	run,
	revisions,
	repo,
	lang,
	compact,
	collapse,
	onExpand,
	onOpenNode,
}: {
	run: RepoRun;
	revisions: readonly Revision[];
	repo: PinnedRepo | null;
	lang: Lang;
	compact: boolean;
	/** Folds the table when this turns true (375px: the tour, the drawer or the title block opened); the user can open it again. */
	collapse: boolean;
	onExpand: () => void;
	onOpenNode: ((nodeId: string) => void) | null;
}) {
	const [open, setOpen] = useState(!compact);
	useEffect(() => {
		if (collapse) setOpen(false);
	}, [collapse]);
	const fade = useEdgeFade<HTMLDivElement>();
	const auditor = run.stages.auditor;
	const failed = !run.audit && (auditor.status === "failed" || auditor.status === "timeout");
	const checking = !run.audit && run.isLive && BUSY.includes(run.phase) && auditor.status === "started" && Boolean(run.map);
	const canRetry = failed && run.analysis?.status === "partial" && !BUSY.includes(run.phase);
	if (!run.audit && !failed && !checking) return null;

	const risks = revisions.filter((revision) => revision.mark !== null).length;
	const highlights = revisions.length - risks;

	return (
		<section aria-label={t("revisions.title", {}, lang)} className="pointer-events-auto w-[380px] max-w-full rounded-xs border border-node-border bg-sheet">
			<div className="flex h-9 items-center gap-3 px-2">
				<h2 className="drawing-label">{t("revisions.title", {}, lang)}</h2>
				{run.audit && (
					<span className="flex items-center gap-2 font-mono text-11 tabular-nums">
						<span className="flex items-center gap-1 text-pen-auditor">
							<Triangle aria-hidden className="size-2.5" strokeWidth={2.5} />
							{risks}
						</span>
						<span className="flex items-center gap-1 text-approve-green">
							<Check aria-hidden className="size-3" strokeWidth={3} />
							{highlights}
						</span>
					</span>
				)}
				<span className="ml-auto flex items-center gap-4">
					{canRetry && (
						<button
							type="button"
							onClick={run.retryAuditor}
							className="relative h-7 min-w-16 rounded-xs border border-ink-1 bg-ink-1 px-2 text-12 font-medium text-paper after:absolute after:-inset-2"
						>
							{t(actionKey("retry"), {}, lang)}
						</button>
					)}
					<button
						type="button"
						aria-expanded={open}
						aria-label={t(open ? "revisions.collapse" : "revisions.expand", {}, lang)}
						onClick={() => {
							if (!open) onExpand();
							setOpen(!open);
						}}
						className="relative grid size-8 place-items-center rounded-xs text-ink-3 hover:text-ink-1 after:absolute after:-inset-1.5"
					>
						<ChevronUp aria-hidden className={`size-4 transition-transform ${open ? "" : "rotate-180"}`} />
					</button>
				</span>
			</div>

			{open && (
				<div
					ref={fade.ref}
					onScroll={fade.onScroll}
					style={fade.style}
					className="max-h-[min(264px,32vh)] overflow-y-auto overscroll-contain border-t border-node-border [scrollbar-width:thin]"
				>
					{failed && (
						<p role="status" className="px-2 py-2 text-12 text-pen-auditor">
							{t("revisions.failed", {}, lang)} {t(recoveryFor(auditor.error ?? "agent_timeout").message, { seconds: 0 }, lang)}
						</p>
					)}
					{checking && <p className="px-2 py-2 text-12 text-ink-3">{t("revisions.checking", {}, lang)}</p>}
					{run.audit && (
						<ol>
							{revisions.map(({ finding, mark }) => {
								const nodeId = finding.nodeIds?.[0];
								return (
									<li key={finding.id} className="grid grid-cols-[28px_1fr] gap-x-1 border-b border-hairline px-2 py-2 last:border-b-0">
										<span className="font-mono text-11 leading-5 tabular-nums">
											{mark === null ? (
												<Check aria-hidden className="size-3.5 text-approve-green" strokeWidth={3} />
											) : (
												<span className="text-pen-auditor">△{mark}</span>
											)}
										</span>
										<span className="min-w-0">
											{/* One line per finding as in 6.6 (severity, category, title), wrapping rather than cutting; evidence below. */}
											<span className="block text-14 leading-5 text-ink-1">
												{finding.severity && <span className={`mr-2 font-mono text-11 ${finding.severity === "high" ? "text-pen-auditor" : "text-ink-2"}`}>{t(`revisions.severity.${finding.severity}`, {}, lang)}</span>}
												<span className="mr-2 text-11 text-ink-3">{t(`revisions.category.${finding.category}`, {}, lang)}</span>
												{nodeId && onOpenNode ? (
													<button type="button" onClick={() => onOpenNode(nodeId)} className="relative text-left after:absolute after:inset-x-0 after:-top-1 after:bottom-0 hover:underline hover:underline-offset-4 max-sm:flex max-sm:min-h-11 max-sm:w-full max-sm:items-center">
														<AgentText text={finding.title} />
													</button>
												) : (
													<AgentText text={finding.title} />
												)}
												{!finding.nodeIds?.length && <span className="ml-2 text-11 text-ink-3">{t("revisions.offMap", {}, lang)}</span>}
											</span>
											{repo && finding.evidence.length > 0 && (
												<span className="flex flex-col">
													{finding.evidence.map((ref) => (
														<a
															key={`${ref.path}${lineAnchor(ref)}`}
															href={fileUrl(repo, ref)}
															target="_blank"
															rel="noreferrer"
															className="flex min-h-6 min-w-0 items-center gap-1 font-mono text-11 text-ink-2 hover:text-ink-1 max-sm:min-h-11"
														>
															<span className="[overflow-wrap:anywhere]">
																{ref.path}
																{lineAnchor(ref).replace("#L", ":").replace("-L", "–")}
															</span>
															<span className="flex h-[1lh] shrink-0 items-center"><ArrowUpRight aria-hidden className="size-3" /></span>
														</a>
													))}
												</span>
											)}
										</span>
									</li>
								);
							})}
						</ol>
					)}
				</div>
			)}
		</section>
	);
}
