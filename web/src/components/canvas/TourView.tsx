import { ReactFlowProvider } from "@xyflow/react";
import { motion } from "motion/react";
import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { buildGraph } from "../../lib/graph";
import type { Lang } from "../../lib/i18n";
import type { RepoRun } from "../../lib/run";
import { useTheme } from "../../theme/theme";
import { Banners } from "../banners/Banners";
import { ErrorCard } from "../errors/ErrorCard";
import { GeneralNotes } from "../notes/GeneralNotes";
import { TitleBlock } from "../titleblock/TitleBlock";
import { DrawingCanvas } from "./DrawingCanvas";
import { DrawingHeader } from "./DrawingHeader";

const COMPACT = "(max-width: 639px)";
function useCompact(): boolean {
	return useSyncExternalStore(
		(listener) => {
			const query = matchMedia(COMPACT);
			query.addEventListener("change", listener);
			return () => query.removeEventListener("change", listener);
		},
		() => matchMedia(COMPACT).matches,
	);
}

// Pixel padding (React Flow 13) that keeps the first fit clear of the notes column and the title block. The top grows
// to the column's measured bottom when banners and notes run taller than this.
const PAD_WIDE = { top: 216, right: 48, bottom: 208, left: 48 };
const PAD_COMPACT = { top: 136, right: 16, bottom: 80, left: 16 };

/**
 * `/tour/:owner/:repo` (U2): the drawing, its header, the notes column, banners, the error card and the title block.
 * Everything comes from `useRepoRun`. `selectedId` and the focus it implies are the seam U3's drawer and tour plug into.
 */
export default function TourView({ owner, repo, run, lang, treeRef }: { owner: string; repo: string; run: RepoRun; lang: Lang; treeRef: string | null }) {
	const theme = useTheme();
	const compact = useCompact();
	const graph = useMemo(() => (run.map ? buildGraph({ map: run.map, audit: run.audit, excerpts: run.analysis?.excerpts }) : null), [run.map, run.audit, run.analysis]);
	const [picked, setPicked] = useState<string | null>(null);
	const selectedId = picked && graph?.nodes.some((node) => node.id === picked) ? picked : null;
	const focus = useMemo(() => (graph && selectedId ? graph.neighborhood(selectedId) : null), [graph, selectedId]);
	// A new structure (another commit) gets a fresh first fit; a language switch keeps ids and positions, so the view stays.
	const structure = graph?.nodes.map((node) => node.id).join() ?? "";

	// Bottom of the banners, notes and error card, measured after every render (a bail-out when unchanged), so the
	// first fit and every Fit view frame the drawing below them. The camera never moves on its own afterwards.
	const column = useRef<HTMLDivElement>(null);
	const [columnBottom, setColumnBottom] = useState(0);
	useLayoutEffect(() => {
		const element = column.current;
		const last = element?.lastElementChild;
		const next = element && last ? Math.ceil(last.getBoundingClientRect().bottom - element.parentElement!.getBoundingClientRect().top) : 0;
		setColumnBottom((previous) => (previous === next ? previous : next));
	});
	const fitViewOptions = useMemo(() => {
		const padding = compact ? PAD_COMPACT : PAD_WIDE;
		return { padding: { ...padding, top: Math.max(padding.top, columnBottom + 16) } };
	}, [compact, columnBottom]);

	return (
		<ReactFlowProvider>
			<main className="flex h-[calc(100dvh-48px)] flex-col">
				<DrawingHeader run={run} owner={owner} repo={repo} lang={lang} />
				<div className="relative min-h-0 flex-1 overflow-hidden">
					{graph ? (
						// Cached results only fade in, at most 200ms (PRD 5.8, P7).
						<motion.div key={structure} className="absolute inset-0" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.16 }}>
							<DrawingCanvas
								graph={graph}
								repo={`${owner}/${repo}`}
								lang={lang}
								theme={theme}
								focus={focus}
								selectedId={selectedId}
								onSelect={setPicked}
								fitViewOptions={fitViewOptions}
								controlsClassName="max-sm:!mb-16"
							/>
						</motion.div>
					) : (
						<div className="paper-grid absolute inset-0" />
					)}
					<div ref={column} className="pointer-events-none absolute inset-x-4 top-4 bottom-16 flex flex-col items-start gap-2 overflow-y-auto sm:bottom-4">
						<Banners run={run} lang={lang} treeRef={treeRef} />
						<GeneralNotes run={run} lang={lang} />
						{run.phase === "failed" && run.error && !run.map && <ErrorCard run={run} lang={lang} onRetry={run.rerun} />}
					</div>
					<div className="pointer-events-none absolute right-4 bottom-4 max-sm:left-4">
						<TitleBlock run={run} owner={owner} repo={repo} lang={lang} />
					</div>
				</div>
			</main>
		</ReactFlowProvider>
	);
}
