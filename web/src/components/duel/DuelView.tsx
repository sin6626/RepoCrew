import { ArrowLeftRight, Plus, TriangleAlert } from "lucide-react";
import { useState } from "react";
import type { Analysis } from "../../lib/contract.gen";
import { useRepoDuel, type DuelPair, type RepoDuel } from "../../lib/duel";
import { recoveryFor } from "../../lib/errors";
import { buildGraph, type RepoGraph } from "../../lib/graph";
import { t, type DictKey, type Lang } from "../../lib/i18n";
import { duelHref, navigate } from "../../lib/route";
import { useTheme } from "../../theme/theme";
import { NodeDrawer } from "../drawer/NodeDrawer";
import { nodeRiskSeverity, numberFindings, revisionMarks, type Revision, type RiskSeverity } from "../revisions/numbering";
import { Tooltip } from "../ui/tooltip";
import { useCompact } from "../ui/use-compact";
import { useCountdown } from "../ui/use-countdown";
import { usePrefersReducedMotion } from "../ui/use-reduced-motion";
import { DuelPicker } from "./DuelPicker";
import { MetricsTable, VerdictCard } from "./DuelReport";
import { DuelSide } from "./DuelSide";

/** `/duel` picks the two repositories; `/duel/<o1>/<r1>/vs/<o2>/<r2>` compares them (PRD V3-01). Loaded only here. */
export default function DuelView({ pair, lang }: { pair: DuelPair | null; lang: Lang }) {
	return pair ? <DuelBoard pair={pair} lang={lang} /> : <DuelPicker lang={lang} />;
}

interface Drawn {
	graph: RepoGraph;
	revisions: Revision[];
	marks: Map<string, number[]> | null;
	riskLevels: Map<string, RiskSeverity> | null;
}
// One analysis object, one graph: swapping sides hands the same objects over, so nothing is laid out again.
const drawn = new WeakMap<Analysis, Drawn>();
function drawingOf(analysis: Analysis | null): Drawn | null {
	if (!analysis) return null;
	let entry = drawn.get(analysis);
	if (!entry) {
		const revisions = analysis.audit ? numberFindings(analysis.audit) : [];
		entry = {
			graph: buildGraph({ map: analysis.map, audit: analysis.audit, excerpts: analysis.excerpts }),
			revisions,
			marks: analysis.audit ? revisionMarks(revisions) : null,
			riskLevels: analysis.audit ? nodeRiskSeverity(revisions) : null,
		};
		drawn.set(analysis, entry);
	}
	return entry;
}

const PHASE: Record<RepoDuel["phase"], DictKey> = {
	idle: "tour.phase.resolving",
	loading: "tour.phase.resolving",
	running: "tour.phase.analyzing",
	done: "tour.phase.done",
	partial: "tour.phase.partial",
	failed: "tour.phase.failed",
};
const ACTION =
	"relative inline-flex h-8 shrink-0 items-center justify-center gap-2 rounded-xs border border-control-border bg-sheet px-2 text-14 text-ink-1 transition-[background-color] hover:bg-paper after:absolute after:-inset-1.5 disabled:border-hairline disabled:text-ink-3 disabled:hover:bg-sheet max-sm:w-8 max-sm:px-0";

/**
 * The comparison table: both drawings side by side (stacked below 640px), the code metrics and Auditor's verdict.
 * Sides are keyed by repository, so Swap moves the two drawings and keeps their zoom; the URL follows (`duelHref`).
 */
function DuelBoard({ pair, lang }: { pair: DuelPair; lang: Lang }) {
	const duel = useRepoDuel(pair, lang);
	const theme = useTheme();
	const compact = useCompact();
	const reduced = usePrefersReducedMotion();
	// P7: only a duel the agents work on in front of the visitor animates, and never with reduced motion.
	const live = duel.isLive && !reduced;
	// The open node is remembered by repository, so it stays open when the sides change places.
	const [picked, setPicked] = useState<{ repo: string; id: string } | null>(null);
	const shown = duel.pair ?? pair;
	const sides = [
		{ letter: "A" as const, target: shown.a, analysis: duel.a },
		{ letter: "B" as const, target: shown.b, analysis: duel.b },
	].map((side) => ({ ...side, key: `${side.target.owner}/${side.target.repo}`, drawing: drawingOf(side.analysis) }));
	// A URL naming one repository twice (refused as invalid_input) still needs two distinct keys.
	if (sides[0].key === sides[1].key) sides[1].key += "#B";
	const open = picked && sides.find((side) => side.key === picked.repo && side.drawing);
	const node = open ? (open.drawing!.graph.nodes.find((candidate) => candidate.id === picked!.id)?.data.node ?? null) : null;
	const drawer = open ?? sides.find((side) => side.drawing) ?? null;

	function swap() {
		const next = duel.swap();
		if (next) navigate(duelHref(next, lang));
	}

	return (
		// The page scrolls inside main with a stable gutter: both drawings get their final width before their first fit.
		<main className="h-[calc(100dvh-48px)] overflow-y-auto bg-paper [scrollbar-gutter:stable]">
			<div className="flex h-12 items-center gap-3 px-4 shadow-[inset_0_-1px_0_var(--hairline)] sm:px-6">
				<h1 className="shrink-0 font-mono text-14 text-ink-1">{t("duel.title", {}, lang)}</h1>
				<span className="drawing-label shrink-0">{t(duel.phase === "done" && !duel.isLive ? "tour.phase.cached" : PHASE[duel.phase], {}, lang)}</span>
				<div className="ml-auto flex items-center gap-3">
					<Tooltip label={t("duel.swap", {}, lang)}>
						{/* Nothing to swap without both drawings (failed, including one repository twice). */}
						<button type="button" aria-label={t("duel.swap", {}, lang)} disabled={duel.phase === "failed"} aria-disabled={duel.phase === "failed"} onClick={swap} className={`${ACTION} sm:min-w-28`}>
							<ArrowLeftRight aria-hidden className="size-4 shrink-0" />
							<span className="max-sm:sr-only">{t("duel.swap", {}, lang)}</span>
						</button>
					</Tooltip>
					<Tooltip label={t("duel.again", {}, lang)}>
						<a
							href={duelHref(null, lang)}
							aria-label={t("duel.again", {}, lang)}
							onClick={(event) => {
								if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
								event.preventDefault();
								navigate(duelHref(null, lang));
							}}
							className={ACTION}
						>
							<Plus aria-hidden className="size-4 shrink-0" />
							<span className="max-sm:sr-only">{t("duel.again", {}, lang)}</span>
						</a>
					</Tooltip>
				</div>
			</div>

			<div className="grid grid-cols-2 border-b border-node-border max-sm:grid-cols-1 [&>*+*]:border-l [&>*+*]:border-node-border max-sm:[&>*+*]:border-t max-sm:[&>*+*]:border-l-0">
				{sides.map((side) => (
					<DuelSide
						key={side.key}
						letter={side.letter}
						target={side.target}
						analysis={side.analysis}
						graph={side.drawing?.graph ?? null}
						marks={side.drawing?.marks ?? null}
						riskLevels={side.drawing?.riskLevels ?? null}
						failed={duel.phase === "failed"}
						lang={lang}
						theme={theme}
						live={live}
						selectedId={picked?.repo === side.key ? picked.id : null}
						onSelect={(id) => setPicked(id ? { repo: side.key, id } : null)}
					/>
				))}
			</div>

			<div className="mx-auto grid max-w-[1200px] gap-8 px-4 py-6 sm:px-6 lg:grid-cols-2">
				{duel.phase === "failed" ? (
					<DuelFailed duel={duel} lang={lang} />
				) : (
					<>
						<MetricsTable duel={duel} lang={lang} />
						<VerdictCard duel={duel} lang={lang} />
					</>
				)}
			</div>

			{drawer?.drawing && (
				<NodeDrawer
					node={node}
					graph={drawer.drawing.graph}
					analysis={drawer.analysis}
					revisions={drawer.drawing.revisions}
					ask={null}
					lang={lang}
					compact={compact}
					returnFocus
					onSelect={(id) => setPicked({ repo: drawer.key, id })}
					onClose={() => setPicked(null)}
				/>
			)}
		</main>
	);
}

/** `failed`: the two drawings could not both be had. The reason, and a way to try again or pick other repositories. */
function DuelFailed({ duel, lang }: { duel: RepoDuel; lang: Lang }) {
	const code = duel.error ?? "backend_unavailable";
	const recovery = recoveryFor(code);
	const wait = useCountdown(recovery.countdown ? duel.retryAfterSec : null);
	const same = code === "invalid_input" && duel.pair !== null && `${duel.pair.a.owner}/${duel.pair.a.repo}` === `${duel.pair.b.owner}/${duel.pair.b.repo}`;
	return (
		<section role="alert" className="rounded-xs border border-node-border bg-sheet p-6 max-sm:p-4 lg:col-span-2 lg:max-w-[640px]">
			<p className="flex items-center gap-2 font-mono text-11 text-ink-3">
				<TriangleAlert aria-hidden className="size-3.5 text-pen-auditor" />
				{code}
			</p>
			<h2 className="mt-2 text-16 font-semibold text-ink-1">{t("duel.failed", {}, lang)}</h2>
			<p className="mt-1 text-14 text-ink-2 tabular-nums">{same ? t("duel.same", {}, lang) : t(recovery.message, { seconds: wait ?? duel.retryAfterSec ?? "" }, lang)}</p>
			<div className="mt-4 flex flex-wrap gap-3">
				{!same && (
					<button
						type="button"
						disabled={Boolean(wait)}
						onClick={duel.retry}
						className="inline-flex h-9 min-w-28 items-center justify-center rounded-xs border border-ink-1 bg-ink-1 px-3 text-14 font-medium text-paper tabular-nums disabled:opacity-40 max-sm:h-11"
					>
						{wait ? t("actions.wait", { seconds: wait }, lang) : t("actions.retry", {}, lang)}
					</button>
				)}
				<a
					href={duelHref(null, lang)}
					onClick={(event) => {
						if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
						event.preventDefault();
						navigate(duelHref(null, lang));
					}}
					className="inline-flex h-9 min-w-28 items-center justify-center rounded-xs border border-control-border bg-sheet px-3 text-14 text-ink-1 hover:bg-paper max-sm:h-11"
				>
					{t("duel.pick", {}, lang)}
				</a>
			</div>
		</section>
	);
}
