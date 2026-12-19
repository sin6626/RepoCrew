import { ReactFlowProvider } from "@xyflow/react";
import { ArrowUpRight } from "lucide-react";
import { motion } from "motion/react";
import type { Analysis } from "../../lib/contract.gen";
import type { RepoGraph } from "../../lib/graph";
import { t, type Lang } from "../../lib/i18n";
import type { RepoTarget } from "../../lib/repoInput";
import { navigate, tourHref } from "../../lib/route";
import type { Theme } from "../../theme/theme";
import { DrawingCanvas, ZOOM_STRIP } from "../canvas/DrawingCanvas";
import type { RiskSeverity } from "../revisions/numbering";
import { useNarrow } from "../ui/use-compact";
import { usePrefersReducedMotion } from "../ui/use-reduced-motion";

// Clear of the zoom controls on the left edge (16px margin, 32px buttons); no other overlay sits on a duel drawing.
const FIT = { padding: { top: 24, right: 24, bottom: 24, left: 64 } };
// Below 768px the controls are a 44px strip in the bottom-right corner (16px margin): the fit keeps 12px above it.
const FIT_NARROW = { padding: { top: 24, right: 16, bottom: 16 + ZOOM_STRIP + 12, left: 16 } };
// A half-page (or 375px) sheet holds a whole 10-module drawing only well below the full page's 0.25; zoom in from there.
const MIN_ZOOM = 0.1;

/**
 * One side of the comparison table: its sheet letter, `owner/repo@sha`, a way to the full tour, and the drawing in its
 * own React Flow provider, so each side zooms and fits on its own. Cached drawings only fade in (P7); the inking, dots
 * and clouds play only when `live`.
 */
export function DuelSide({
	letter,
	target,
	analysis,
	graph,
	marks,
	riskLevels = null,
	failed,
	lang,
	theme,
	live,
	selectedId,
	onSelect,
}: {
	letter: "A" | "B";
	target: RepoTarget;
	analysis: Analysis | null;
	graph: RepoGraph | null;
	marks: Map<string, number[]> | null;
	riskLevels?: Map<string, RiskSeverity> | null;
	/** The duel gave up before this side was drawn. */
	failed: boolean;
	lang: Lang;
	theme: Theme;
	live: boolean;
	selectedId: string | null;
	onSelect: (nodeId: string | null) => void;
}) {
	const still = usePrefersReducedMotion();
	const narrow = useNarrow();
	const repo = analysis?.repo ?? null;
	const name = repo?.fullName ?? `${target.owner}/${target.repo}`;
	const focus = graph && selectedId ? graph.neighborhood(selectedId) : null;
	const href = repo ? tourHref(repo.owner, repo.name, { lang, sha: repo.commitSha }) : null;

	return (
		<section aria-label={t("duel.side", { letter, repo: name }, lang)} className="flex min-w-0 flex-col">
			<header className="flex h-10 shrink-0 items-center gap-3 border-b border-node-border bg-sheet px-4 max-sm:h-11">
				<span className="grid size-6 shrink-0 place-items-center rounded-xs border border-node-border font-mono text-12 text-ink-1">{letter}</span>
				<h2 className="min-w-0 truncate font-mono text-14 text-ink-1">
					{name}
					{repo && <span className="text-ink-3 tabular-nums">@{repo.commitSha.slice(0, 7)}</span>}
				</h2>
				{href && (
					<a
						href={href}
						onClick={(event) => {
							if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
							event.preventDefault();
							navigate(href);
						}}
						className="relative ml-auto flex shrink-0 items-center gap-1 text-12 text-ink-2 hover:text-ink-1 after:absolute after:-inset-x-2 after:-inset-y-2.5 max-sm:after:-inset-y-3.5"
					>
						{t("duel.openTour", {}, lang)}
						<ArrowUpRight aria-hidden className="size-3" />
					</a>
				)}
			</header>
			<div className="relative h-[clamp(320px,56dvh,600px)] overflow-hidden max-sm:h-[52dvh]">
				{graph ? (
					<ReactFlowProvider>
						{/* Remounts only for another structure: swapping sides moves this drawing, it does not redraw it. */}
						<motion.div key={graph.nodes.map((node) => node.id).join()} className="absolute inset-0" initial={still ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.16 }}>
							<DrawingCanvas
								graph={graph}
								repo={name}
								lang={lang}
								theme={theme}
								focus={focus}
								selectedId={selectedId}
								onSelect={onSelect}
								fitViewOptions={narrow ? FIT_NARROW : FIT}
								marks={marks}
								riskLevels={riskLevels}
								live={live}
								minZoom={MIN_ZOOM}
							/>
						</motion.div>
					</ReactFlowProvider>
				) : (
					<div className="paper-grid absolute inset-0 grid place-items-center px-6 text-center">
						<p className="font-mono text-12 text-ink-3" aria-live="polite">
							{t(failed ? "duel.notDrawn" : "duel.drawing", { repo: name }, lang)}
						</p>
					</div>
				)}
			</div>
		</section>
	);
}
