import { getViewportForBounds, ReactFlowProvider, useReactFlow } from "@xyflow/react";
import { motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useAsk } from "../../lib/ask";
import { buildGraph, NODE_HEIGHT, NODE_WIDTH } from "../../lib/graph";
import type { Lang } from "../../lib/i18n";
import type { Phase, RepoRun } from "../../lib/run";
import { currentStep, useTour } from "../../lib/tour";
import { useTheme } from "../../theme/theme";
import { AskDrawer } from "../ask/AskDrawer";
import { Banners } from "../banners/Banners";
import { DRAWER_WIDTH, NodeDrawer, SHEET_HEIGHT } from "../drawer/NodeDrawer";
import { ErrorCard } from "../errors/ErrorCard";
import { GeneralNotes } from "../notes/GeneralNotes";
import { numberFindings, revisionMarks } from "../revisions/numbering";
import { Revisions } from "../revisions/Revisions";
import { TitleBlock } from "../titleblock/TitleBlock";
import { DetailCallout } from "../tour/DetailCallout";
import { TourPanel } from "../tour/TourPanel";
import { DrawingCanvas, MIN_ZOOM } from "./DrawingCanvas";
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
// A revision cloud and its △ numbers rise up to 35px above a card at the tour's 1.25 zoom (RepoNode).
const MARKS_ABOVE = 32;

/** How far to move a span so it lies inside [min, max]; a span longer than the room is centred in it. */
function nudge(start: number, end: number, min: number, max: number): number {
	if (end - start > max - min) return (min + max - start - end) / 2;
	return start < min ? min - start : end > max ? max - end : 0;
}

/** `/tour/:owner/:repo`: the drawing and everything around it. The camera helpers need the React Flow provider. */
export default function TourView(props: { owner: string; repo: string; run: RepoRun; lang: Lang; treeRef: string | null }) {
	return (
		<ReactFlowProvider>
			<TourScreen {...props} />
		</ReactFlowProvider>
	);
}

/**
 * The drawing, its header, notes, banners, the error card, the revision table, the title block, the node drawer, the
 * repository question drawer and the 5-step tour. Data comes from `useRepoRun` and `graph.ts`; tour state only from
 * `tour.ts`; follow-up questions only from `ask.ts`.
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
	// The repository question drawer. It and the node drawer share one place on screen, so one closes the other.
	const [asking, setAsking] = useState(false);
	const analysis = run.analysis;
	// One conversation per commit for the whole page: the node drawers and the repository drawer all add to it.
	const ask = useAsk(analysis && { owner: analysis.repo.owner, repo: analysis.repo.name }, analysis?.repo.commitSha ?? null, lang);
	// The revision table and the title block (its full block below 640px) are open or folded here, so folding them for
	// the tour or the drawer happens in the same render that opens those, and the camera measures the folded layout.
	const [revisionsOpen, setRevisionsOpen] = useState(!compact);
	const [titleOpen, setTitleOpen] = useState(false);
	const selected = (picked && graph?.nodes.find((node) => node.id === picked)) || null;
	// A rerun drops the analysis, and with it the conversation: the drawer closes and stays closed when it is back.
	const askOpen = asking && analysis !== null;
	useEffect(() => {
		if (!analysis) setAsking(false);
	}, [analysis]);
	const drawerOpen = selected !== null || askOpen;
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
	const measureOverlay = useCallback(() => {
		const top = canvas.current?.getBoundingClientRect().top ?? 0;
		const bottomOf = (element: HTMLElement | null) => {
			const last = element?.lastElementChild;
			return last ? Math.ceil(last.getBoundingClientRect().bottom - top) : 0;
		};
		return { left: bottomOf(column.current), right: bottomOf(side.current) };
	}, []);
	const [overlay, setOverlay] = useState({ left: 0, right: 0 });
	useLayoutEffect(() => {
		const next = measureOverlay();
		setOverlay((previous) => (previous.left === next.left && previous.right === next.right ? previous : next));
	});
	const paddingFor = useCallback(
		({ left, right }: { left: number; right: number }) => {
			const base = compact ? PAD_COMPACT : PAD_WIDE;
			return { ...base, top: Math.max(base.top, left + 16, right + 16) };
		},
		[compact],
	);
	const padding = useMemo(() => paddingFor(overlay), [paddingFor, overlay]);
	const fitViewOptions = useMemo(() => ({ padding }), [padding]);
	// Measured when a step flies, not taken from the last render: entering the tour folds panels in that same commit.
	const tourPadding = useRef(() => padding);
	tourPadding.current = () => {
		const now = paddingFor(measureOverlay());
		return {
			...now,
			top: now.top + MARKS_ABOVE,
			bottom: compact ? now.bottom + TOUR_PANEL + 8 : Math.max(now.bottom, TOUR_PANEL + 32),
			right: now.right + (drawerOpen && !compact ? DRAWER_WIDTH : 0),
		};
	};

	// Each step flies the camera to its focus group: smooth, 720ms, straight there with reduced motion (V1-05). The
	// target is computed here and set at once: React Flow 13 queues `fitView()` and reads its options from the store a
	// frame later, by which time folding the panels has changed the `fitViewOptions` prop and replaced them.
	useEffect(() => {
		if (!tour.active || !step || !canvas.current) return;
		const { clientWidth: width, clientHeight: height } = canvas.current;
		const target = getViewportForBounds(flow.getNodesBounds(step.focusNodeIds), width, height, MIN_ZOOM, 1.25, tourPadding.current());
		void flow.setViewport(target, { duration: reducedMotion() ? 0 : 720, interpolate: "smooth", ease: easeInOutCubic });
	}, [flow, tour.active, step]);

	const exitTour = useCallback(() => {
		const viewport = controller.exit();
		if (viewport) void flow.setViewport(viewport, { duration: reducedMotion() ? 0 : 480, interpolate: "smooth", ease: easeInOutCubic });
	}, [controller, flow]);

	// A rerun leaves the finished states: the tour closes, its 5-second clock stops and the camera goes back to where it was.
	useEffect(() => {
		if (tour.active && !TOUR_READY.includes(run.phase)) exitTour();
	}, [tour.active, run.phase, exitTour]);

	const reveal = useRef<string | null>(null);
	/**
	 * Opens a node's drawer, from the drawing, a chip in the drawer or a revision. Mid-tour it pauses autoplay and stops
	 * the camera where it is (Rauno: interrupt at once). Below 640px the expanded panels fold to make room for the sheet.
	 */
	const select = useCallback(
		(nodeId: string | null) => {
			if (nodeId && tour.active) {
				controller.nodeClick();
				void flow.setViewport(flow.getViewport());
			}
			if (nodeId && compact) {
				setRevisionsOpen(false);
				setTitleOpen(false);
			}
			if (nodeId) setAsking(false);
			reveal.current = nodeId;
			setPicked(nodeId);
		},
		[tour.active, controller, flow, compact],
	);

	// 6.6: once the drawer and the folded panels are laid out, a picked node that is not wholly in sight slides in,
	// keeping the zoom: beside the 440px drawer or above the bottom sheet, below the overlays at the top.
	useLayoutEffect(() => {
		const nodeId = reveal.current;
		reveal.current = null;
		const node = nodeId && graph?.nodes.find((candidate) => candidate.id === nodeId);
		if (!node || !canvas.current) return;
		const { clientWidth: width, clientHeight: height } = canvas.current;
		// The left column (notes, and the revision table below 640px) is what stays in view; on wide screens the drawer
		// covers the revision table and the title block.
		const below = measureOverlay().left;
		const room = compact
			? { left: 16, right: width - 16, top: below + 8, bottom: height - innerHeight * SHEET_HEIGHT - 8 }
			: { left: 24, right: width - DRAWER_WIDTH - 24, top: below + 16, bottom: height - (tour.active ? TOUR_PANEL + 32 : 24) };
		const { x, y, zoom } = flow.getViewport();
		const dx = nudge(node.position.x * zoom + x, (node.position.x + NODE_WIDTH) * zoom + x, room.left, room.right);
		const dy = nudge(node.position.y * zoom + y, (node.position.y + NODE_HEIGHT) * zoom + y, room.top, room.bottom);
		if (dx || dy) void flow.setViewport({ x: x + dx, y: y + dy, zoom }, { duration: reducedMotion() ? 0 : 260 });
	});

	const startTour = useCallback(() => {
		setPicked(null);
		setAsking(false);
		if (compact) {
			setRevisionsOpen(false);
			setTitleOpen(false);
		}
		controller.enter(flow.getViewport());
	}, [controller, flow, compact]);

	/** Opens or closes the repository questions. Mid-tour, opening pauses autoplay, as a node click does. */
	const toggleAsk = () => {
		if (askOpen) return setAsking(false);
		if (tour.active) controller.pause();
		setPicked(null);
		if (compact) {
			setRevisionsOpen(false);
			setTitleOpen(false);
		}
		setAsking(true);
	};

	const repoMeta = run.analysis?.repo ?? run.scout?.repo ?? null;
	// Below 640px the revision table and the title block take turns: opening one folds the other. What sits under the
	// bottom sheet (zoom controls, title row) steps aside while it is open; the zoom controls also give way to the
	// expanded title block, which covers them.
	const sheetOpen = compact && drawerOpen;
	const openRevisions = (open: boolean) => {
		setRevisionsOpen(open);
		if (open && compact) setTitleOpen(false);
	};
	const openTitle = (open: boolean) => {
		setTitleOpen(open);
		if (open && compact) setRevisionsOpen(false);
	};
	const revisionTable = <Revisions run={run} revisions={revisions} repo={repoMeta} lang={lang} open={revisionsOpen} onOpenChange={openRevisions} onOpenNode={graph ? select : null} />;

	return (
		<main className="flex h-[calc(100dvh-48px)] flex-col">
			<DrawingHeader run={run} owner={owner} repo={repo} lang={lang} tourReady={Boolean(graph) && TOUR_READY.includes(run.phase)} touring={tour.active} onStartTour={startTour} asking={askOpen} onAsk={toggleAsk} />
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
							controlsHidden={tour.active || sheetOpen || (compact && titleOpen)}
							// P7: the inking, the ink dots and the clouds only for a run this page follows, never with reduced motion.
							live={run.isLive && !(still ?? reducedMotion())}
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
						<TitleBlock run={run} owner={owner} repo={repo} lang={lang} open={titleOpen} onOpenChange={openTitle} />
					</div>
				)}
				{tour.active && !sheetOpen && (
					<div data-overlay className="pointer-events-none absolute bottom-4 left-4 max-sm:right-4 max-sm:bottom-[72px]">
						<TourPanel state={tour} step={step} controller={controller} lang={lang} compact={compact} drawerOpen={drawerOpen} onExit={exitTour} />
					</div>
				)}
			</div>
			{graph && (
				<NodeDrawer
					node={selected?.data.node ?? null}
					graph={graph}
					analysis={analysis}
					revisions={revisions}
					ask={analysis ? ask : null}
					lang={lang}
					compact={compact}
					returnFocus={!tour.active}
					onSelect={select}
					onClose={() => setPicked(null)}
				/>
			)}
			{graph && analysis && <AskDrawer open={askOpen} returnFocus={!tour.active} ask={ask} analysis={analysis} graph={graph} lang={lang} compact={compact} onSelect={select} onClose={() => setAsking(false)} />}
		</main>
	);
}
