import { getViewportForBounds, ReactFlowProvider, useReactFlow } from "@xyflow/react";
import { motion } from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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
import { RunStatus } from "../errors/RunStatus";
import { ModuleList, resolveDrawingView, ViewSwitch, type DrawingView } from "../list/ModuleList";
import { GeneralNotes } from "../notes/GeneralNotes";
import { nodeRiskSeverity, numberFindings, revisionMarks } from "../revisions/numbering";
import { Revisions } from "../revisions/Revisions";
import { TitleBlock } from "../titleblock/TitleBlock";
import { DetailCallout } from "../tour/DetailCallout";
import { TourPanel } from "../tour/TourPanel";
import { useCompact, useNarrow, useWide } from "../ui/use-compact";
import { usePrefersReducedMotion } from "../ui/use-reduced-motion";
import { DrawingCanvas, MIN_ZOOM, ZOOM_STRIP } from "./DrawingCanvas";
import { DrawingHeader } from "./DrawingHeader";
import { clearPadding, completeHiddenFit, INITIAL_HIDDEN_FIT, syncHiddenFit, type CornerPanel, type HiddenFitState } from "./fit";
import { QuickPeek } from "./QuickPeek";
import { CLOUD_REACH } from "./RepoNode";
import { drawerNodeId, EMPTY_SELECTION, openDrawer, peekNodeId, selectedNodeId, selectFromMap, type NodeSelection } from "./selection";

const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

// PRD 5.7: the tour only runs on a finished drawing.
const TOUR_READY: readonly Phase[] = ["cached", "stale", "done", "partial"];

// Pixel padding (React Flow 13) that keeps tour steps and fits below 768px clear of the overlays: notes and revisions
// at the top, the title block (and the tour panel) at the bottom. The top grows to the overlays' measured bottoms when
// they run taller.
const PAD_WIDE = { top: 216, right: 48, bottom: 208, left: 48 };
// From 768px a fit keeps 16px from each corner panel and 32px from the canvas edges, and stops at the tour's zoom.
const GAP = 16;
const PAD_DESK = { top: 32, right: 32, bottom: 32, left: 32 };
const FIT_MAX_ZOOM = 1.25;
const PAD_COMPACT = { top: 136, right: 16, bottom: 80, left: 16 };
// Below 640px the zoom strip sits 72px up, over the title block's row; a fit keeps the cards 12px above it.
const STRIP_BOTTOM = 72;
const PAD_STRIP = STRIP_BOTTOM + ZOOM_STRIP + 12;
// Below 768px a fit may zoom out this far, so a wide drawing is never cut off at the sides.
const NARROW_MIN_ZOOM = 0.1;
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
	const narrow = useNarrow();
	const wide = useWide();
	const still = usePrefersReducedMotion();
	const flow = useReactFlow();
	const { state: tour, controller } = useTour();
	const graph = useMemo(() => (run.map ? buildGraph({ map: run.map, audit: run.audit, excerpts: run.analysis?.excerpts }) : null), [run.map, run.audit, run.analysis]);
	const revisions = useMemo(() => (run.audit ? numberFindings(run.audit) : []), [run.audit]);
	const marks = useMemo(() => (run.map && run.audit ? revisionMarks(revisions) : null), [run.map, run.audit, revisions]);
	const riskLevels = useMemo(() => (run.map && run.audit ? nodeRiskSeverity(revisions) : null), [run.map, run.audit, revisions]);
	const [selection, setSelection] = useState<NodeSelection>(EMPTY_SELECTION);
	// The repository question drawer. It and the node drawer share one place on screen, so one closes the other.
	const [asking, setAsking] = useState(false);
	const analysis = run.analysis;
	// One conversation per commit for the whole page: the node drawers and the repository drawer all add to it.
	const ask = useAsk(analysis && { owner: analysis.repo.owner, repo: analysis.repo.name }, analysis?.repo.commitSha ?? null, lang);
	// The revision table and the title block (its full block below 640px) are open or folded here, so folding them for
	// the tour or the drawer happens in the same render that opens those, and the camera measures the folded layout.
	const [revisionsOpen, setRevisionsOpen] = useState(!compact);
	const [titleOpen, setTitleOpen] = useState(false);
	// Below 768px the drawing opens in List view by default; once toggled, the choice stays for this repository
	// (including language switches) and resets on another repository.
	const [preferredView, setPreferredView] = useState<DrawingView | null>(null);
	const view = resolveDrawingView(narrow, preferredView);
	const listing = narrow && view === "list" && graph !== null;
	const activeId = selectedNodeId(selection);
	const activeNode = (activeId && graph?.nodes.find((node) => node.id === activeId)) || null;
	const peekId = peekNodeId(selection, { tourActive: tour.active, listing });
	const peekNode = (peekId && graph?.nodes.find((node) => node.id === peekId)) || null;
	const openDrawerId = drawerNodeId(selection);
	const drawerNode = (openDrawerId && graph?.nodes.find((node) => node.id === openDrawerId)) || null;
	const activeFile = selection.mode === "drawer" ? selection.activeFile : null;
	const fileFocusSeq = selection.mode === "drawer" ? selection.fileSeq : 0;
	// A rerun drops the analysis, and with it the conversation: the drawer closes and stays closed when it is back.
	const askOpen = asking && analysis !== null;
	useEffect(() => {
		if (!analysis) setAsking(false);
	}, [analysis]);
	const drawerOpen = drawerNode !== null || askOpen;
	const peekOpen = peekNode !== null;
	const step = currentStep(run.map, tour);
	// The active node's neighborhood wins over the tour step: a clicked module highlights its own up- and downstream.
	const focus = useMemo(() => {
		if (graph && activeNode) return graph.neighborhood(activeNode.id);
		if (step) return { nodeIds: new Set(step.focusNodeIds), edgeIds: new Set(step.focusEdgeIds) };
		return null;
	}, [graph, activeNode, step]);
	// A new structure (another commit) gets a fresh first fit; a language switch keeps ids and positions, so the view stays.
	const structure = graph?.nodes.map((node) => node.id).join() ?? "";

	// Bottoms of the left column (banners, notes, error card) and the revision table, how far the title block and the
	// tour panel rise from the bottom edge, and the canvas with its four corner panels, measured after every render (a
	// bail-out when unchanged), so the first fit, Fit view and every tour step frame the drawing between them, and the
	// list scrolls clear of the bottom panels.
	const canvas = useRef<HTMLDivElement>(null);
	const column = useRef<HTMLDivElement>(null);
	const side = useRef<HTMLDivElement>(null);
	const titleBox = useRef<HTMLDivElement>(null);
	const panelBox = useRef<HTMLDivElement>(null);
	const peekBox = useRef<HTMLDivElement>(null);
	const measureOverlay = useCallback(() => {
		const box = canvas.current?.getBoundingClientRect();
		const top = box?.top ?? 0;
		const bottomOf = (element: HTMLElement | null) => {
			const last = element?.lastElementChild;
			return last ? Math.ceil(last.getBoundingClientRect().bottom - top) : 0;
		};
		const rise = (element: HTMLElement | null) => (element && box ? Math.ceil(box.bottom - element.getBoundingClientRect().top) : 0);
		// How far the panels in one corner reach into the canvas, plus the gap; 0 for a corner with nothing shown.
		const corner = (elements: Iterable<Element>, left: boolean, isTop: boolean): CornerPanel => {
			const rects = [...elements].map((element) => element.getBoundingClientRect()).filter((rect) => rect.width > 0 && rect.height > 0);
			if (!box || !rects.length) return { left, top: isTop, x: 0, y: 0 };
			const x = left ? Math.max(...rects.map((rect) => rect.right)) - box.left : box.right - Math.min(...rects.map((rect) => rect.left));
			const y = isTop ? Math.max(...rects.map((rect) => rect.bottom)) - box.top : box.bottom - Math.min(...rects.map((rect) => rect.top));
			return { left, top: isTop, x: Math.ceil(x) + GAP, y: Math.ceil(y) + GAP };
		};
		return {
			left: bottomOf(column.current),
			right: bottomOf(side.current),
			bottom: Math.max(rise(titleBox.current), rise(panelBox.current)),
			peekBottom: rise(peekBox.current),
			width: box?.width ?? 0,
			height: box?.height ?? 0,
			// The notices, the revision table, the title block and the zoom controls, for the fit from 768px.
			corners: [
				corner(column.current?.children ?? [], true, true),
				corner(side.current ? [side.current] : [], false, true),
				corner(titleBox.current ? [titleBox.current] : [], false, false),
				corner(canvas.current?.querySelectorAll(".react-flow__panel.bottom.left") ?? [], true, false),
			],
		};
	}, []);
	const [overlay, setOverlay] = useState<ReturnType<typeof measureOverlay>>({ left: 0, right: 0, bottom: 0, peekBottom: 0, width: 0, height: 0, corners: [] });
	useLayoutEffect(() => {
		const next = measureOverlay();
		setOverlay((previous) => (JSON.stringify(previous) === JSON.stringify(next) ? previous : next));
	});
	const paddingFor = useCallback(
		({ left, right }: { left: number; right: number }) => {
			const base = compact ? PAD_COMPACT : PAD_WIDE;
			return { ...base, top: Math.max(base.top, left + 16, right + 16) };
		},
		[compact],
	);
	const drawing = useMemo(() => {
		if (!graph) return null;
		const xs = graph.nodes.map((node) => node.position.x);
		const ys = graph.nodes.map((node) => node.position.y);
		return { width: Math.max(...xs) - Math.min(...xs) + NODE_WIDTH, height: Math.max(...ys) - Math.min(...ys) + NODE_HEIGHT };
	}, [graph]);
	// From 768px the fit goes below or beside each corner panel, whichever draws the drawing larger (builder feedback: a
	// 10-module drawing came out at 0.49 under the revision table), with room for any revision clouds all round. Below
	// that the zoom strip only stands in the drawing's way below 640px; from 640px it sits in a corner the fit already
	// keeps clear.
	const padding = useMemo(() => {
		if (!narrow && drawing) return clearPadding(drawing, overlay, overlay.corners, PAD_DESK, FIT_MAX_ZOOM, marks?.size ? CLOUD_REACH : undefined);
		const room = paddingFor(overlay);
		return compact ? { ...room, bottom: Math.max(room.bottom, PAD_STRIP) } : room;
	}, [narrow, drawing, marks, paddingFor, overlay, compact]);
	const fitViewOptions = useMemo(() => (narrow ? { padding } : { padding, maxZoom: FIT_MAX_ZOOM }), [narrow, padding]);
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

	// When a drawing first mounts behind the mobile List view, run one initial fit the first time Map is revealed
	// (once the map overlays are mounted and measured). Subsequent List <-> Map switches preserve the user's camera.
	const hiddenFit = useRef<HiddenFitState>(INITIAL_HIDDEN_FIT);
	useEffect(() => {
		hiddenFit.current = syncHiddenFit(hiddenFit.current, structure, listing);
		if (listing || !hiddenFit.current.pending || !graph || !canvas.current) return;
		const frame = requestAnimationFrame(() => {
			if (!canvas.current) return;
			if (tour.active && step) {
				const { clientWidth: width, clientHeight: height } = canvas.current;
				const target = getViewportForBounds(flow.getNodesBounds(step.focusNodeIds), width, height, MIN_ZOOM, 1.25, tourPadding.current());
				void flow.setViewport(target, { duration: 0 });
				hiddenFit.current = completeHiddenFit(hiddenFit.current);
				return;
			}
			const measured = measureOverlay();
			const freshPadding =
				!narrow && drawing
					? clearPadding(drawing, measured, measured.corners, PAD_DESK, FIT_MAX_ZOOM, marks?.size ? CLOUD_REACH : undefined)
					: (() => {
							const room = paddingFor(measured);
							return compact ? { ...room, bottom: Math.max(room.bottom, PAD_STRIP) } : room;
						})();
			void flow.fitView({
				padding: freshPadding,
				minZoom: narrow ? NARROW_MIN_ZOOM : MIN_ZOOM,
				...(narrow ? {} : { maxZoom: FIT_MAX_ZOOM }),
				duration: 0,
			});
			hiddenFit.current = completeHiddenFit(hiddenFit.current);
		});
		return () => cancelAnimationFrame(frame);
	}, [structure, listing, graph, drawing, marks, tour.active, step, flow, narrow, compact, measureOverlay, paddingFor]);

	const reveal = useRef<string | null>(null);
	/**
	 * Handles a map node click (or pane click / Esc with `null`). When the Detail drawer is closed and the tour is not
	 * running, this opens the in-map Key Files Quick Peek instead of covering the canvas.
	 */
	const selectOnMap = useCallback(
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
			setSelection((previous) => selectFromMap(previous, nodeId, { tourActive: tour.active }));
		},
		[tour.active, controller, flow, compact],
	);

	/**
	 * Opens the full Detail drawer for a node (from Quick Peek, List view, Revisions, Ask or upstream/downstream chips),
	 * optionally focusing and scrolling to a specific key file.
	 */
	const inspectNode = useCallback(
		(nodeId: string, filePath: string | null = null) => {
			if (tour.active) {
				controller.nodeClick();
				void flow.setViewport(flow.getViewport());
			}
			if (compact) {
				setRevisionsOpen(false);
				setTitleOpen(false);
			}
			setAsking(false);
			reveal.current = nodeId;
			setSelection((previous) => openDrawer(previous, nodeId, filePath));
		},
		[tour.active, controller, flow, compact],
	);

	const clearSelection = useCallback(() => {
		setSelection(EMPTY_SELECTION);
	}, []);

	// 6.6: once Quick Peek or the drawer and folded panels are laid out, a picked node that is not wholly in sight slides
	// in, keeping the zoom: above Quick Peek, beside the 440px drawer or above the bottom sheet, below the top overlays.
	useLayoutEffect(() => {
		const nodeId = reveal.current;
		reveal.current = null;
		const node = nodeId && graph?.nodes.find((candidate) => candidate.id === nodeId);
		if (!node || !canvas.current) return;
		const { clientWidth: width, clientHeight: height } = canvas.current;
		const measured = measureOverlay();
		const below = measured.left;
		const room = drawerNode
			? compact
				? { left: 16, right: width - 16, top: below + 8, bottom: height - innerHeight * SHEET_HEIGHT - 8 }
				: { left: 24, right: width - DRAWER_WIDTH - 24, top: below + 16, bottom: height - (tour.active ? TOUR_PANEL + 32 : 24) }
			: { left: 16, right: width - 16, top: below + 12, bottom: height - (measured.peekBottom ? measured.peekBottom + 16 : 24) };
		const { x, y, zoom } = flow.getViewport();
		const dx = nudge(node.position.x * zoom + x, (node.position.x + NODE_WIDTH) * zoom + x, room.left, room.right);
		const dy = nudge(node.position.y * zoom + y, (node.position.y + NODE_HEIGHT) * zoom + y, room.top, room.bottom);
		if (dx || dy) void flow.setViewport({ x: x + dx, y: y + dy, zoom }, { duration: reducedMotion() ? 0 : 260 });
	});

	const startTour = useCallback(() => {
		setSelection(EMPTY_SELECTION);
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
		setSelection(EMPTY_SELECTION);
		if (compact) {
			setRevisionsOpen(false);
			setTitleOpen(false);
		}
		setAsking(true);
	};

	const repoMeta = run.analysis?.repo ?? run.scout?.repo ?? null;
	// Below 640px the revision table and the title block take turns: opening one folds the other. What sits under the
	// bottom sheet (zoom controls, title row) steps aside while it is open; on viewports below 1024px they also step
	// aside for the in-map Quick Peek bar so it never collides with the title block or zoom strip.
	const sheetOpen = compact && drawerOpen;
	const hideBottomChrome = sheetOpen || (peekOpen && !wide);
	const openRevisions = (open: boolean) => {
		setRevisionsOpen(open);
		if (open && compact) setTitleOpen(false);
	};
	const openTitle = (open: boolean) => {
		setTitleOpen(open);
		if (open && compact) setRevisionsOpen(false);
	};
	const revisionTable = <Revisions run={run} revisions={revisions} repo={repoMeta} lang={lang} open={revisionsOpen} onOpenChange={openRevisions} onOpenNode={graph ? (nodeId) => inspectNode(nodeId) : null} />;
	// What floats over the top of the map; in the list it heads the list instead, so nothing covers a card.
	const notices = (
		<>
			<Banners run={run} lang={lang} treeRef={treeRef} />
			<RunStatus run={run} lang={lang} />
			<GeneralNotes run={run} lang={lang} />
			{run.phase === "failed" && run.error && !run.map && <ErrorCard run={run} lang={lang} onRetry={run.rerun} />}
			{(compact || listing) && revisionTable}
		</>
	);

	return (
		<main className="flex h-[calc(100dvh-48px)] flex-col">
			<DrawingHeader run={run} owner={owner} repo={repo} lang={lang} tourReady={Boolean(graph) && TOUR_READY.includes(run.phase)} touring={tour.active} onStartTour={startTour} asking={askOpen} onAsk={toggleAsk} />
			{narrow && <ViewSwitch view={graph ? view : "map"} onChange={setPreferredView} modules={graph ? graph.nodes.length : null} lang={lang} />}
			<div ref={canvas} className="relative min-h-0 flex-1 overflow-hidden">
				{graph ? (
					// Behind the list the map stays laid out but unseen and inert (React Flow sets each node visible itself, so
					// `visibility` would not hide them), so going back to it keeps its camera and never draws it again.
					<div className={`absolute inset-0 ${listing ? "opacity-0" : ""}`} inert={listing}>
						{/* Cached results only fade in, at most 200ms (PRD 5.8, P7); with reduced motion they just appear. */}
						<motion.div key={structure} className="absolute inset-0" initial={still ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.16 }}>
							<DrawingCanvas
								graph={graph}
								repo={`${owner}/${repo}`}
								lang={lang}
								theme={theme}
								focus={focus}
								selectedId={activeNode?.id ?? null}
								onSelect={selectOnMap}
								fitViewOptions={fitViewOptions}
								marks={marks}
								riskLevels={riskLevels}
								controlsHidden={tour.active || hideBottomChrome || (compact && titleOpen)}
								// P7: the inking, the ink dots and the clouds only for a run this page follows, never with reduced motion.
								live={run.isLive && !still}
								controlsClassName="max-sm:!mb-[72px]"
								// Below 640px the title block is a row along the bottom and the strip goes right above it; from 640px
								// the title block takes the bottom right, so the strip takes the bottom left.
								controlsSide={compact ? "right" : "left"}
								// Below 768px a fit may go below 0.25 (as a duel sheet does), so the whole drawing lands between the
								// panels at the top and the bottom with nothing cut off; pinch, the zoom buttons or the list read it.
								minZoom={narrow ? NARROW_MIN_ZOOM : MIN_ZOOM}
							/>
						</motion.div>
					</div>
				) : (
					<div className="paper-grid absolute inset-0" />
				)}
				{listing ? (
					<ModuleList
						graph={graph}
						marks={marks}
						riskLevels={riskLevels}
						focus={focus}
						selectedId={activeNode?.id ?? null}
						repo={`${owner}/${repo}`}
						pinnedRepo={repoMeta}
						lang={lang}
						header={notices}
						// Above the title block and the tour panel, or above the bottom sheet while it is open.
						bottom={sheetOpen ? Math.ceil(innerHeight * SHEET_HEIGHT) : overlay.bottom + 4}
						onSelect={(nodeId) => inspectNode(nodeId)}
						onSelectFile={(nodeId, filePath) => inspectNode(nodeId, filePath)}
					/>
				) : (
					<>
						{/* Panels the detail callout keeps clear of are marked data-overlay. */}
						{graph && step && <DetailCallout graph={graph} nodeIds={step.focusNodeIds} step={tour.step} />}
						<div ref={column} data-overlay className="pointer-events-none absolute inset-x-4 top-4 bottom-16 flex flex-col items-start gap-2 overflow-y-auto sm:bottom-4">
							{notices}
						</div>
						{!compact && (
							<div ref={side} data-overlay className="pointer-events-none absolute top-4 right-4">
								{revisionTable}
							</div>
						)}
					</>
				)}
				{!hideBottomChrome && (
					<div ref={titleBox} data-overlay className="pointer-events-none absolute right-4 bottom-4 max-sm:bottom-5 max-sm:left-4">
						<TitleBlock run={run} owner={owner} repo={repo} lang={lang} open={titleOpen} onOpenChange={openTitle} />
					</div>
				)}
				{peekNode && graph && (
					<div
						ref={peekBox}
						data-overlay
						className="pointer-events-none absolute inset-x-4 bottom-4 z-20 flex justify-center max-sm:inset-x-3 max-sm:bottom-3 lg:right-[412px] lg:left-[64px]"
					>
						<QuickPeek
							node={peekNode.data.node}
							layer={graph.layerOf(peekNode.id)}
							repo={repoMeta}
							lang={lang}
							onInspectFile={(filePath) => inspectNode(peekNode.id, filePath)}
							onInspectModule={() => inspectNode(peekNode.id)}
							onClose={clearSelection}
						/>
					</div>
				)}
				{tour.active && !sheetOpen && (
					<div ref={panelBox} data-overlay className="pointer-events-none absolute bottom-4 left-4 max-sm:right-4 max-sm:bottom-[72px]">
						<TourPanel state={tour} step={step} controller={controller} lang={lang} compact={compact} drawerOpen={drawerOpen} onExit={exitTour} />
					</div>
				)}
			</div>
			{graph && (
				<NodeDrawer
					node={drawerNode?.data.node ?? null}
					graph={graph}
					analysis={analysis}
					revisions={revisions}
					ask={analysis ? ask : null}
					lang={lang}
					compact={compact}
					returnFocus={!tour.active}
					activeFile={activeFile}
					fileFocusSeq={fileFocusSeq}
					onSelect={(nodeId) => inspectNode(nodeId)}
					onClose={clearSelection}
				/>
			)}
			{graph && analysis && <AskDrawer open={askOpen} returnFocus={!tour.active} ask={ask} analysis={analysis} graph={graph} lang={lang} compact={compact} onSelect={(nodeId) => inspectNode(nodeId)} onClose={() => setAsking(false)} />}
		</main>
	);
}
