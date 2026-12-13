import { ArrowUpRight, ChevronUp } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AGENT_ADDRESSES } from "../../lib/agents";
import { formatNumber, formatSeconds, t, type Lang } from "../../lib/i18n";
import { agentProfileUrl } from "../../lib/links";
import { STAGES, type Phase, type RepoRun, type StageName, type StageView } from "../../lib/run";
import { CopyButton } from "../ui/copy-button";
import { CrewMark, CREW, shortAddress } from "./crew";

const TERMINAL: readonly Phase[] = ["cached", "stale", "done", "partial", "failed"];

/**
 * Starts of the stages this page watched begin, on the local clock. Only a live run ticks (PRD 5.8, P7):
 * a replay shows the original StageRecord durations and nothing moves.
 */
function useLiveElapsed(run: RepoRun): (stage: StageName) => number | null {
	const starts = useRef<Partial<Record<StageName, number>>>({});
	const [now, setNow] = useState(() => Date.now());
	const running = run.isLive && !TERMINAL.includes(run.phase) && STAGES.some((stage) => run.stages[stage].status === "started");

	useEffect(() => {
		starts.current = {};
	}, [run.runId]);
	useEffect(() => {
		for (const stage of STAGES) if (run.stages[stage].status === "started") starts.current[stage] ??= Date.now();
	}, [run.stages]);
	useEffect(() => {
		if (!running) return;
		const timer = setInterval(() => setNow(Date.now()), 100);
		return () => clearInterval(timer);
	}, [running]);

	return (stage) => {
		const start = starts.current[stage];
		return running && start ? Math.max(0, now - start) : null;
	};
}

type Cell = { text: string; tone: "ink" | "muted" | "alert" };

function timeCell(view: StageView, run: RepoRun, elapsed: number | null, lang: Lang): Cell {
	switch (view.status) {
		case "done":
			return { text: view.durationMs === null ? "—" : formatSeconds(view.durationMs, lang), tone: "ink" };
		case "failed":
		case "timeout":
			return { text: t(`titleblock.status.${view.status}`, {}, lang), tone: "alert" };
		case "skipped":
			return { text: t("titleblock.status.skipped", {}, lang), tone: "muted" };
		case "started":
			// A stage still open when the run ended was cut off, it is not running.
			if (TERMINAL.includes(run.phase)) return { text: t("titleblock.status.stopped", {}, lang), tone: "muted" };
			return { text: elapsed === null ? "—" : formatSeconds(elapsed, lang), tone: "ink" };
		default:
			return { text: TERMINAL.includes(run.phase) ? "—" : t("titleblock.status.pending", {}, lang), tone: "muted" };
	}
}

const TONE = { ink: "text-ink-1", muted: "text-ink-3", alert: "text-pen-auditor" } as const;

/**
 * TechStack 6.6 title block, bottom-right of the drawing: who surveyed, drew and checked it (V1-02), the drawing
 * number `fullName@sha`, replay or live, and the Coordinator. The grid lines are the title block's own ruling.
 * Below 640px it folds into one bottom row; the toggle opens the full block above it.
 */
export function TitleBlock({
	run,
	owner,
	repo,
	lang,
	collapse = false,
	onExpand,
}: {
	run: RepoRun;
	owner: string;
	repo: string;
	lang: Lang;
	collapse?: boolean;
	onExpand?: () => void;
}) {
	const elapsed = useLiveElapsed(run);
	const [open, setOpen] = useState(false);
	// 375px: the expanded block folds back when the tour, the drawer or the revision table opens.
	useEffect(() => {
		if (collapse) setOpen(false);
	}, [collapse]);
	const meta = run.analysis?.repo ?? run.scout?.repo ?? null;
	const sheet = `${meta?.fullName ?? `${owner}/${repo}`}${meta ? `@${meta.commitSha.slice(0, 7)}` : ""}`;
	const coverage = (run.analysis?.scout ?? run.scout)?.coverage;
	// Short date and 24-hour time: a 380px block has no room for the long form, and replays are recent.
	const createdAt = run.analysis ? new Intl.DateTimeFormat(lang, { dateStyle: "short", timeStyle: "short", hourCycle: "h23" }).format(new Date(run.analysis.createdAt)) : null;
	const when = run.isLive ? t("titleblock.live", {}, lang) : createdAt ? t("titleblock.replayAt", { time: createdAt }, lang) : null;
	const cells = Object.fromEntries(STAGES.map((stage) => [stage, timeCell(run.stages[stage], run, elapsed(stage), lang)])) as Record<StageName, Cell>;

	return (
		<section aria-label={t("titleblock.label", {}, lang)} className="pointer-events-auto font-mono text-11 max-sm:w-full">
			<div className={`w-[380px] rounded-xs border border-node-border bg-sheet max-sm:w-full ${open ? "max-sm:rounded-b-none max-sm:border-b-0" : "max-sm:hidden"}`}>
				{STAGES.map((stage) => {
					const view = run.stages[stage];
					const cell = cells[stage];
					return (
						<div key={stage} data-stage={stage} data-status={view.status} className="grid h-9 grid-cols-[40px_92px_1fr_68px_68px] items-center border-b border-node-border max-sm:h-11">
							<span className="drawing-label flex h-full items-center border-r border-node-border pr-1 pl-2 whitespace-nowrap">{t(`titleblock.role.${stage}`, {}, lang)}</span>
							<span className="flex h-full items-center gap-2 border-r border-node-border px-2 font-sans text-14 text-ink-1">
								<CrewMark stage={stage} />
								{CREW[stage].name}
							</span>
							<span className="flex h-full min-w-0 items-center justify-between border-r border-node-border pr-1 pl-1 text-ink-2">
								<span className="truncate leading-4">
									<span className="max-sm:hidden">{shortAddress(view.agentAddress)}</span>
									<span className="sm:hidden">…{view.agentAddress.slice(-3)}</span>
								</span>
								<CopyButton
									text={view.agentAddress}
									label={t("titleblock.copyAddress", { name: CREW[stage].name }, lang)}
									copiedLabel={t("titleblock.copied", {}, lang)}
									className="relative grid size-5 shrink-0 place-items-center rounded-xs text-ink-3 hover:text-ink-1 after:absolute after:-inset-1 max-sm:after:-inset-3"
								/>
							</span>
							<span className={`flex h-full items-center justify-end border-r border-node-border pr-2 pl-1 whitespace-nowrap tabular-nums ${TONE[cell.tone]}`}>{cell.text}</span>
							<span title={view.model ?? undefined} className="truncate px-1 text-ink-2">
								{view.model ?? "—"}
							</span>
						</div>
					);
				})}
				{/* The two footer rows wrap rather than cut: long repository names and every locale's date stay whole. */}
				<div className="flex min-h-9 flex-wrap items-center justify-between gap-x-3 border-b border-node-border px-2 py-1">
					<span className="flex min-w-0 items-baseline gap-2">
						<span className="drawing-label shrink-0">{t("titleblock.sheet", {}, lang)}</span>
						<span className="text-12 text-ink-1 [overflow-wrap:anywhere]">{sheet}</span>
					</span>
					<a
						href={agentProfileUrl(AGENT_ADDRESSES.coordinator)}
						target="_blank"
						rel="noreferrer"
						aria-label={t("home.crew.profile", { name: "Coordinator" }, lang)}
						className="flex min-h-6 shrink-0 items-center gap-1 text-ink-2 hover:text-ink-1 max-sm:min-h-11"
					>
						Coordinator
						<ArrowUpRight aria-hidden className="size-3" />
					</a>
				</div>
				<div className="flex min-h-9 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-2 py-2 tabular-nums max-sm:flex-col max-sm:items-start">
					<span className="text-ink-2">{when ?? "—"}</span>
					{coverage && (
						<span className="shrink-0 text-ink-3">{t("titleblock.coverage", { kept: formatNumber(coverage.keptFiles, lang), total: formatNumber(coverage.totalFiles, lang), excerpt: formatNumber(coverage.excerptFiles, lang) }, lang)}</span>
					)}
				</div>
			</div>

			{/* 375px: one row with the three pens and their times; the full block opens above it. */}
			<button
				type="button"
				aria-expanded={open}
				aria-label={t(open ? "titleblock.collapse" : "titleblock.expand", {}, lang)}
				onClick={() => {
					if (!open) onExpand?.();
					setOpen(!open);
				}}
				className={`flex h-11 w-full items-center gap-3 rounded-xs border border-node-border bg-sheet px-3 sm:hidden ${open ? "rounded-t-none" : ""}`}
			>
				{STAGES.map((stage) => (
					<span key={stage} className={`flex items-center gap-2 whitespace-nowrap tabular-nums ${TONE[cells[stage].tone]}`}>
						<CrewMark stage={stage} />
						{cells[stage].text}
					</span>
				))}
				<span className="ml-auto truncate text-ink-3">{run.isLive ? "" : run.analysis ? t("tour.phase.cached", {}, lang) : ""}</span>
				<ChevronUp aria-hidden className={`size-4 shrink-0 text-ink-3 transition-transform ${open ? "" : "rotate-180"}`} />
			</button>
		</section>
	);
}
