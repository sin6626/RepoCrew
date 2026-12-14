import { ChevronLeft, ChevronRight, Pause, Play, X } from "lucide-react";
import { useEffect } from "react";
import type { TourStep } from "../../lib/contract.gen";
import { t, type Lang } from "../../lib/i18n";
import { canGoBack, canGoForward, TOUR_LENGTH, type TourController, type TourState } from "../../lib/tour";
import { AgentText } from "../AgentText";
import { Tooltip } from "../ui/tooltip";
import { useEdgeFade } from "../ui/use-edge-fade";

const BUTTON =
	"relative grid size-8 place-items-center rounded-xs border border-control-border bg-sheet text-ink-1 transition-[background-color] hover:bg-paper after:absolute after:-inset-1.5 disabled:text-ink-3 disabled:hover:bg-sheet";

/**
 * Keys that belong to whatever has focus: typing (the question box too), the language list, the expert picker's
 * arrows, a focused button's own Space, and Esc inside an open popup (the share popover, a drawer) that closes it.
 */
function ownsKey(target: EventTarget | null, key: string): boolean {
	if (!(target instanceof HTMLElement)) return false;
	if (target.closest("input, textarea, select, [contenteditable='true'], [role='combobox'], [role='listbox'], [role='radiogroup']")) return true;
	if (key === "Escape") return Boolean(target.closest("[role='dialog']"));
	return key === " " && Boolean(target.closest("button, a"));
}

/**
 * The tour's narration panel, bottom-left (V1-05, 6.6). It is always six lines tall: one line of step index circles,
 * then five for the title and narration (longer text scrolls inside). Previous, play and next sit in a fixed column on
 * the panel's left edge, so no title or language moves them. Keys: ← → step, Space plays or pauses, Esc exits.
 */
export function TourPanel({
	state,
	step,
	controller,
	lang,
	compact,
	drawerOpen,
	onExit,
}: {
	state: TourState;
	step: TourStep | null;
	controller: TourController;
	lang: Lang;
	compact: boolean;
	drawerOpen: boolean;
	onExit: () => void;
}) {
	useEffect(() => {
		function onKey(event: KeyboardEvent) {
			if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || ownsKey(event.target, event.key)) return;
			if (event.key === "ArrowRight") controller.next();
			else if (event.key === "ArrowLeft") controller.prev();
			else if (event.key === " ") controller.toggle();
			// With the drawer open, Esc closes the drawer first; the tour stays.
			else if (event.key === "Escape" && !drawerOpen) onExit();
			else return;
			// A key the tour took goes no further: a focused node (where the closed drawer hands focus back) would read
			// Space or Esc as "select me", reopen the drawer and pause the tour again. Enter still opens a focused node.
			event.stopPropagation();
			event.preventDefault();
		}
		// Capture phase: the tour hears its keys before anything on the page (a node, the drawer) acts on them.
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, [controller, drawerOpen, onExit]);

	const play = t(state.playing ? "guide.pause" : "guide.play", {}, lang);
	const fade = useEdgeFade<HTMLDivElement>();
	return (
		<section aria-label={t("guide.label", {}, lang)} className="pointer-events-auto box-content flex h-36 w-[438px] max-w-[calc(100%-2px)] rounded-xs border border-node-border bg-sheet">
			<div className="flex w-12 shrink-0 flex-col items-center gap-3 border-r border-node-border py-3">
				<Tooltip label={t("guide.prev", {}, lang)} side="right">
					<button type="button" aria-label={t("guide.prev", {}, lang)} disabled={!canGoBack(state)} onClick={controller.prev} className={BUTTON}>
						<ChevronLeft aria-hidden className="size-4" />
					</button>
				</Tooltip>
				<Tooltip label={play} side="right">
					<button type="button" aria-label={play} aria-pressed={state.playing} disabled={!state.playing && state.step >= TOUR_LENGTH} onClick={controller.toggle} className={BUTTON}>
						{state.playing ? <Pause aria-hidden className="size-4" /> : <Play aria-hidden className="size-4" />}
					</button>
				</Tooltip>
				<Tooltip label={t("guide.next", {}, lang)} side="right">
					<button type="button" aria-label={t("guide.next", {}, lang)} disabled={!canGoForward(state)} onClick={controller.next} className={BUTTON}>
						<ChevronRight aria-hidden className="size-4" />
					</button>
				</Tooltip>
			</div>
			<div className="relative flex min-w-0 flex-1 flex-col py-3 pr-3 pl-4">
				<div className="flex h-5 shrink-0 items-center gap-3 pr-8">
					<span className="font-mono text-12 text-ink-2 tabular-nums">
						{state.step} / {TOUR_LENGTH}
					</span>
					{/* Index circles jump to a step from 640px up (24px targets, 12px apart). Below that they only show
					    progress: 44px targets would not fit, and the 44px previous and next buttons do the stepping. */}
					<span className="flex items-center gap-3">
						{Array.from({ length: TOUR_LENGTH }, (_, index) => index + 1).map((index) => {
							const dot = `relative size-3 rounded-full border border-ink-1 ${index === state.step ? "bg-ink-1" : "bg-transparent"}`;
							return compact ? (
								<span key={index} aria-hidden className={dot} />
							) : (
								<button
									key={index}
									type="button"
									aria-label={t("guide.step", { n: index }, lang)}
									aria-current={index === state.step ? "step" : undefined}
									onClick={() => controller.goto(index)}
									className={`${dot} after:absolute after:-inset-1.5`}
								/>
							);
						})}
					</span>
				</div>
				{/* Five lines for title and narration; longer text scrolls here and fades where it continues. */}
				<div key={state.step} ref={fade.ref} onScroll={fade.onScroll} style={fade.style} aria-live="polite" className="h-[100px] overflow-y-auto overscroll-contain [scrollbar-width:thin]">
					{step && (
						<>
							<h2 className="text-14 leading-5 font-semibold text-ink-1">{step.title}</h2>
							<AgentText text={step.narration} className="block text-14 leading-5 text-ink-2" />
						</>
					)}
				</div>
				<Tooltip label={t("guide.exit", {}, lang)}>
					<button type="button" aria-label={t("guide.exit", {}, lang)} onClick={onExit} className="absolute top-2 right-2 grid size-7 place-items-center rounded-xs text-ink-3 hover:text-ink-1 after:absolute after:-inset-2">
						<X aria-hidden className="size-4" />
					</button>
				</Tooltip>
			</div>
		</section>
	);
}
