import { RotateCw } from "lucide-react";
import type { DuelMetrics } from "../../lib/contract.gen";
import { CYCLE_LIMIT, type RepoDuel } from "../../lib/duel";
import { recoveryFor } from "../../lib/errors";
import { formatNumber, formatSeconds, t, type DictKey, type Lang } from "../../lib/i18n";
import { AgentText } from "../AgentText";
import { FileLink } from "../drawer/FileLink";
import { CrewMark } from "../titleblock/crew";
import { useCountdown } from "../ui/use-countdown";

// PRD V3-01: two dimensions computed by code from each ArchitectureMap, in the PRD's order.
const DIMENSIONS: readonly { title: DictKey; rows: readonly (keyof DuelMetrics)[] }[] = [
	{ title: "duel.metrics.complexity", rows: ["nodeCount", "edgeCount"] },
	{ title: "duel.metrics.coupling", rows: ["couplingRatio", "maxInDegree", "maxOutDegree", "cycleCount"] },
];

function value(metrics: DuelMetrics | null, key: keyof DuelMetrics, lang: Lang): string {
	if (!metrics) return "—";
	const number = metrics[key];
	if (key === "couplingRatio") return new Intl.NumberFormat(lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(number);
	if (key === "cycleCount" && number >= CYCLE_LIMIT) return t("duel.metrics.cycleCap", { n: formatNumber(CYCLE_LIMIT, lang) }, lang);
	return formatNumber(number, lang);
}

const BUTTON =
	"relative inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-xs border border-control-border bg-sheet px-3 text-14 text-ink-1 tabular-nums transition-[background-color] hover:bg-paper disabled:text-ink-3 disabled:hover:bg-sheet max-sm:h-11";

/** The two dimensions side by side, ruled like a drawing's schedule: names left, numbers right-aligned in mono. */
export function MetricsTable({ duel, lang }: { duel: RepoDuel; lang: Lang }) {
	const names = [duel.pair?.a, duel.pair?.b].map((target) => (target ? `${target.owner}/${target.repo}` : ""));
	return (
		<section aria-labelledby="duel-metrics">
			<h2 id="duel-metrics" className="drawing-label">
				{t("duel.metrics.title", {}, lang)}
			</h2>
			<table className="mt-2 w-full table-fixed border-collapse border border-node-border bg-sheet text-14">
				<colgroup>
					<col className="w-[46%]" />
					<col className="w-[27%]" />
					<col className="w-[27%]" />
				</colgroup>
				<thead>
					<tr className="h-10 border-b border-node-border">
						<td />
						{names.map((name, index) => (
							<th key={index} scope="col" className="border-l border-node-border px-2 text-right font-normal">
								<span className="flex items-center justify-end gap-2">
									<span className="grid size-5 shrink-0 place-items-center rounded-xs border border-node-border font-mono text-11 text-ink-1">{index ? "B" : "A"}</span>
									{/* Below 640px the column is the letter only; the sheets above carry the same letter and the full name. */}
									<span className="min-w-0 truncate font-mono text-12 text-ink-2 max-sm:sr-only" title={name}>
										{name}
									</span>
								</span>
							</th>
						))}
					</tr>
				</thead>
				{DIMENSIONS.map((dimension) => (
					<tbody key={dimension.title}>
						<tr className="h-8 border-b border-node-border">
							<th scope="colgroup" colSpan={3} className="px-3 text-left font-normal">
								<span className="drawing-label">{t(dimension.title, {}, lang)}</span>
							</th>
						</tr>
						{dimension.rows.map((key) => (
							<tr key={key} className="h-9 border-b border-node-border max-sm:h-11">
								<th scope="row" className="px-3 text-left font-normal text-ink-1">
									{t(`duel.metrics.${key}`, {}, lang)}
								</th>
								<td className="border-l border-node-border px-3 text-right font-mono text-14 text-ink-1 tabular-nums">{value(duel.metricsA, key, lang)}</td>
								<td className="border-l border-node-border px-3 text-right font-mono text-14 text-ink-1 tabular-nums">{value(duel.metricsB, key, lang)}</td>
							</tr>
						))}
					</tbody>
				))}
			</table>
			<p className="mt-2 text-12 text-ink-3">{t("duel.metrics.note", {}, lang)}</p>
		</section>
	);
}

/** Both sides' agents and Auditor while the duel runs, led by each expert's mark like the general notes. */
function Progress({ duel, lang }: { duel: RepoDuel; lang: Lang }) {
	return (
		<div>
			<ol aria-live="polite" className="space-y-1">
				{duel.notes.map((note) => (
					<li key={note.seq} className="grid grid-cols-[10px_1fr] items-start gap-x-2">
						<span className="flex h-5 items-center">{note.stage !== "run" && <CrewMark stage={note.stage} />}</span>
						<span className="text-14 leading-5">
							<AgentText text={note.line} className={note.status === "failed" || note.status === "timeout" ? "text-pen-auditor" : "text-ink-1"} />
							<span className="ml-2 font-mono text-11 whitespace-nowrap text-ink-3 tabular-nums">{formatSeconds(note.elapsedMs, lang)}</span>
						</span>
					</li>
				))}
			</ol>
			<p role="status" className="mt-3 text-12 text-ink-3">
				{t(duel.phase === "running" ? "duel.verdict.comparing" : "duel.loading", {}, lang)}
			</p>
		</div>
	);
}

/** `partial`: both drawings and their numbers stand; only the verdict is missing, with why and a way to ask again. */
function VerdictMissing({ duel, lang }: { duel: RepoDuel; lang: Lang }) {
	const limited = duel.verdictError === "client_rate_limited";
	const wait = useCountdown(limited ? duel.retryAfterSec : null);
	const code = duel.verdictError ?? "agent_timeout";
	const message = limited ? t(wait ? "duel.verdict.wait" : "duel.verdict.ready", { seconds: wait ?? 0 }, lang) : t(recoveryFor(code).message, { seconds: duel.retryAfterSec ?? "" }, lang);
	return (
		<div>
			<p className="text-14 text-ink-2">{t("duel.verdict.missing", {}, lang)}</p>
			<p className="mt-1 text-14 text-pen-auditor tabular-nums">
				<span aria-hidden={limited}>{message}</span>
				{limited && (
					<span role="status" className="sr-only">
						{t("duel.verdict.wait", { seconds: duel.retryAfterSec ?? "" }, lang)}
					</span>
				)}
			</p>
			<button type="button" disabled={Boolean(wait)} onClick={duel.retry} className={`${BUTTON} mt-4 min-w-36`}>
				<RotateCw aria-hidden className="size-4" />
				{wait ? t("actions.wait", { seconds: wait }, lang) : t("duel.verdict.retry", {}, lang)}
			</button>
		</div>
	);
}

/**
 * Auditor's comparison (PRD V3-01): a plain-text summary and, for each side, the evidence paths it cited, each linked
 * at that side's own analyzed commit through `fileUrl()`. While the duel runs it shows the progress instead.
 */
export function VerdictCard({ duel, lang }: { duel: RepoDuel; lang: Lang }) {
	const sides = [
		{ letter: "A", analysis: duel.a, evidence: duel.verdict?.evidenceA ?? [] },
		{ letter: "B", analysis: duel.b, evidence: duel.verdict?.evidenceB ?? [] },
	];
	return (
		<section aria-labelledby="duel-verdict">
			<h2 id="duel-verdict" className="drawing-label flex items-center gap-2 [&:is(:lang(zh),:lang(ja),:lang(ko))]:normal-case">
				<CrewMark stage="auditor" />
				{t("duel.verdict.title", {}, lang)}
			</h2>
			<div className="mt-2 rounded-xs border border-node-border bg-sheet p-4">
				{duel.phase === "done" && duel.verdict ? (
					<>
						<AgentText text={duel.verdict.summary} className="block text-16 leading-[1.6] text-ink-1" />
						<div className="mt-4 grid gap-4 sm:grid-cols-2">
							{sides.map(({ letter, analysis, evidence }) => (
								<div key={letter} className="min-w-0">
									<h3 className="flex items-center gap-2 text-12 text-ink-3">
										<span className="grid size-5 shrink-0 place-items-center rounded-xs border border-node-border font-mono text-11 text-ink-1">{letter}</span>
										<span className="min-w-0 truncate font-mono">{analysis?.repo.fullName}</span>
									</h3>
									<ul aria-label={t("duel.verdict.evidence", { letter }, lang)} className="mt-1">
										{analysis &&
											evidence.map((ref, index) => (
												<li key={index}>
													<FileLink repo={analysis.repo} file={ref} />
												</li>
											))}
									</ul>
								</div>
							))}
						</div>
						{duel.stage?.model && <p className="mt-4 font-mono text-11 text-ink-3">{duel.stage.model}</p>}
					</>
				) : duel.phase === "partial" ? (
					<VerdictMissing duel={duel} lang={lang} />
				) : (
					<Progress duel={duel} lang={lang} />
				)}
			</div>
		</section>
	);
}
