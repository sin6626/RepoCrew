import { ReactFlowProvider, useReactFlow } from "@xyflow/react";
import { motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { buildGraph, NODE_WIDTH } from "../../lib/graph";
import type { Lang } from "../../lib/i18n";
import type { Phase, RepoRun } from "../../lib/run";
import { currentStep, useTour } from "../../lib/tour";
import { useTheme } from "../../theme/theme";
import { Banners } from "../banners/Banners";
import { DRAWER_WIDTH, NodeDrawer } from "../drawer/NodeDrawer";
import { ErrorCard } from "../errors/ErrorCard";
import { GeneralNotes } from "../notes/GeneralNotes";
import { numberFindings, revisionMarks } from "../revisions/numbering";
import { Revisions } from "../revisions/Revisions";
import { TitleBlock } from "../titleblock/TitleBlock";
import { DetailCallout } from "../tour/DetailCallout";
import { TourPanel } from "../tour/TourPanel";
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

const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

// PRD 5.7: the tour only runs on a finished drawing.
const TOUR_READY: readonly Phase[] = ["cached", "stale", "done", "partial"];

// Pixel padding (React Flow 13) that keeps fits clear of the overlays: notes and revisions at the top, the title block
// (and the tour panel) at the bottom. The top grows to the overlays' measured bottoms when they run taller.
const PAD_WIDE = { top: 216, right: 48, bottom: 208, left: 48 };
const PAD_COMPACT = { top: 136, right: 16, bottom: 80, left: 16 };
const TOUR_PANEL = 144;

/** `/tour/:owner/:repo`: the drawing and everything around it. The camera helpers need the React Flow provider. */
export default function TourView(props: { owner: string; repo: string; run: RepoRun; lang: Lang; treeRef: string | null }) {
	return (
		<ReactFlowProvider>
			<TourScreen {...props} />
		</ReactFlowProvider>
	);
}

/**
 * The drawing, its header, notes, banners, the error card, the revision table, the title block, the node drawer and
 * the 5-step tour. Data comes from `useRepoRun` and `graph.ts`; tour state only from `tour.ts`.
 */
function TourScreen({ owner, repo, run, lang, treeRef }: { owner: string; repo: string; run: RepoRun; lang: Lang; treeRef: string | null }) {
	const theme = useTheme();
	const compact = useCompact();
	const still = useReducedMotion();
	const flow = useReactFlow();
	const { state: tour, controller } = useTour();
	const graph = useMemo(() => (run.map ? buildGraph({ map: run.map, audit: run.audit, excerpts: run.analysis?.excerpts }) : null), [run.map, run.audit, run.analysis]);
	const revisions = useMemo(() => (run.audit ? numberFindings(run.audit) : []), [run.audit]);
	const marks = useMemo(() => (run.map && run.audit ? revisionMarks(revisions) : null), [run.map, run.audit, revisions]);
	const [picked, setPicked] = useState<string | null>(null);
	const [expanded, setExpanded] = useState<"revisions" | "titleblock" | null>(null);
	const selected = (picked && graph?.nodes.find((node) => node.id === picked)) || null;
	const step = currentStep(run.map, tour);
	// The drawer's neighborhood wins over the tour step: a node clicked mid-tour shows its own up- and downstream.
	const focus = useMemo(() => {
		if (graph && selected) return graph.neighborhood(selected.id);
		if (step) return { nodeIds: new Set(step.focusNodeIds), edgeIds: new Set(step.focusEdgeIds) };
		return null;
	}, [graph, selected, step]);
	// A new structure (another commit) gets a fresh first fit; a language switch keeps ids and positions, so the view stays.
	const structure = graph?.nodes.map((node) => node.id).join() ?? "";

	// Bottoms of the left column (banners, notes, error card) and the revision table, measured after every render
	// (a bail-out when unchanged), so the first fit, Fit view and every tour step frame the drawing below them.
	const canvas = useRef<HTMLDivElement>(null);
	const column = useRef<HTMLDivElement>(null);
	const side = useRef<HTMLDivElement>(null);
	const [overlay, setOverlay] = useState({ left: 0, right: 0 });
	useLayoutEffect(() => {
		const top = canvas.current?.getBoundingClientRect().top ?? 0;
		const bottomOf = (element: HTMLElement | null) => {
			const last = element?.lastElementChild;
			return last ? Math.ceil(last.getBoundingClientRect().bottom - top) : 0;
		};
		const next = { left: bottomOf(column.current), right: bottomOf(side.current) };
		setOverlay((previous) => (previous.left === next.left && previous.right === next.right ? previous : next));
	});
	const padding = useMemo(() => {
		const base = compact ? PAD_COMPACT : PAD_WIDE;
		return { ...base, top: Math.max(base.top, overlay.left + 16, overlay.right + 16) };
	}, [compact, overlay]);
	const fitViewOptions = useMemo(() => ({ padding }), [padding]);
	const tourPadding = useRef(padding);
	tourPadding.current = {
		...padding,
		bottom: compact ? padding.bottom + TOUR_PANEL + 8 : Math.max(padding.bottom, TOUR_PANEL + 32),
		right: padding.right + (selected && !compact ? DRAWER_WIDTH : 0),
	};

	// Each step flies the camera to its focus group: smooth, 720ms, straight there with reduced motion (V1-05).
	useEffect(() => {
		if (!tour.active || !step) return;
		void flow.fitView({ nodes: step.focusNodeIds.map((id) => ({ id })), padding: tourPadding.current, maxZoom: 1.25, duration: reducedMotion() ? 0 : 720, interpolate: "smooth", ease: easeInOutCubic });
	}, [flow, tour.active, step]);

	const exitTour = useCallback(() => {
		const viewport = controller.exit();
		if (viewport) void flow.setViewport(viewport, { duration: reducedMotion() ? 0 : 480, interpolate: "smooth", ease: easeInOutCubic });
	}, [controller, flow]);

	// A rerun leaves the finished states: the tour closes and its 5-second clock stops.
	useEffect(() => {
		if (tour.active && !TOUR_READY.includes(run.phase)) controller.exit();
	}, [tour.active, run.phase, controller]);

	/** Opens a node's drawer. Mid-tour it pauses autoplay and stops the camera where it is (Rauno: interrupt at once). */
	const select = useCallback(
		(nodeId: string | null) => {
			if (nodeId && tour.active) {
				controller.nodeClick();
				void flow.setViewport(flow.getViewport());
			}
			setPicked(nodeId);
			const node = nodeId && graph?.nodes.find((candidate) => candidate.id === nodeId);
			if (!node || compact || !canvas.current) return;
			// 6.6: slide the node out from under the drawer, keeping the zoom.
			const { x, y, zoom } = flow.getViewport();
			const limit = canvas.current.clientWidth - DRAWER_WIDTH - 24;
			const right = (node.position.x + NODE_WIDTH) * zoom + x;
			const shift = Math.min(right - limit, node.position.x * zoom + x - 24);
			if (shift > 0) void flow.setViewport({ x: x - shift, y, zoom }, { duration: reducedMotion() ? 0 : 260 });
		},
		[tour.active, controller, flow, graph, compact],
	);

	const startTour = useCallback(() => {
		setPicked(null);
		controller.enter(flow.getViewport());
	}, [controller, flow]);

	const repoMeta = run.analysis?.repo ?? run.scout?.repo ?? null;
	// Below 640px the tour panel and the bottom sheet need the room: expanded panels fold away when either opens, and
	// what sits under the sheet (zoom controls, title row) steps aside while it is open.
	// The revision table and the title block also take turns there: opening one folds the other.
	const crowded = compact && (tour.active || selected !== null);
	const sheetOpen = compact && selected !== null;
	const revisionTable = (
		<Revisions
			run={run}
			revisions={revisions}
			repo={repoMeta}
			lang={lang}
			compact={compact}
			collapse={crowded || (compact && expanded === "titleblock")}
			onExpand={() => setExpanded("revisions")}
			onOpenNode={graph ? select : null}
		/>
	);

	return (
		<main className="flex h-[calc(100dvh-48px)] flex-col">
			<DrawingHeader run={run} owner={owner} repo={repo} lang={lang} tourReady={Boolean(graph) && TOUR_READY.includes(run.phase)} touring={tour.active} onStartTour={startTour} />
			<div ref={canvas} className="relative min-h-0 flex-1 overflow-hidden">
				{graph ? (
					// Cached results only fade in, at most 200ms (PRD 5.8, P7); with reduced motion they just appear.
					<motion.div key={structure} className="absolute inset-0" initial={still ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.16 }}>
						<DrawingCanvas
							graph={graph}
							repo={`${owner}/${repo}`}
							lang={lang}
							theme={theme}
							focus={focus}
							selectedId={selected?.id ?? null}
							onSelect={select}
							fitViewOptions={fitViewOptions}
							marks={marks}
							controlsHidden={tour.active || sheetOpen}
							controlsClassName="max-sm:!mb-[72px]"
						/>
					</motion.div>
				) : (
					<div className="paper-grid absolute inset-0" />
				)}
				{/* Panels the detail callout keeps clear of are marked data-overlay. */}
				{graph && step && <DetailCallout graph={graph} nodeIds={step.focusNodeIds} step={tour.step} />}
				<div ref={column} data-overlay className="pointer-events-none absolute inset-x-4 top-4 bottom-16 flex flex-col items-start gap-2 overflow-y-auto sm:bottom-4">
					<Banners run={run} lang={lang} treeRef={treeRef} />
					<GeneralNotes run={run} lang={lang} />
					{run.phase === "failed" && run.error && !run.map && <ErrorCard run={run} lang={lang} onRetry={run.rerun} />}
					{compact && revisionTable}
				</div>
				{!compact && (
					<div ref={side} data-overlay className="pointer-events-none absolute top-4 right-4">
						{revisionTable}
					</div>
				)}
				{!sheetOpen && (
					<div data-overlay className="pointer-events-none absolute right-4 bottom-4 max-sm:bottom-5 max-sm:left-4">
						<TitleBlock run={run} owner={owner} repo={repo} lang={lang} collapse={crowded || (compact && expanded === "revisions")} onExpand={() => setExpanded("titleblock")} />
					</div>
				)}
				{tour.active && !sheetOpen && (
					<div data-overlay className="pointer-events-none absolute bottom-4 left-4 max-sm:right-4 max-sm:bottom-[72px]">
						<TourPanel state={tour} step={step} controller={controller} lang={lang} compact={compact} drawerOpen={selected !== null} onExit={exitTour} />
					</div>
				)}
			</div>
			{graph && (
				<NodeDrawer node={selected?.data.node ?? null} graph={graph} analysis={run.analysis} revisions={revisions} lang={lang} compact={compact} onSelect={select} onClose={() => setPicked(null)} />
			)}
		</main>
	);
}
