import { TriangleAlert } from "lucide-react";
import { actionKey, recoveryFor, type RecoveryAction } from "../../lib/errors";
import { formatNumber, t, type Lang } from "../../lib/i18n";
import { homeHref, navigate } from "../../lib/route";
import { STAGES, type RepoRun } from "../../lib/run";
import { AgentText } from "../AgentText";
import { CREW, CrewMark, shortAddress } from "../titleblock/crew";
import { useCountdown } from "../ui/use-countdown";

/** GitHub's `/languages` gives bytes per language; show up to three that round to at least 1%, e.g. "Python 100%". */
function languageShares(bytes: Record<string, number>, lang: Lang): string {
	const total = Object.values(bytes).reduce((sum, value) => sum + value, 0) || 1;
	const percent = new Intl.NumberFormat(lang, { style: "percent", maximumFractionDigits: 0 });
	return Object.entries(bytes)
		.filter(([, value]) => value / total >= 0.005)
		.sort((a, b) => b[1] - a[1])
		.slice(0, 3)
		.map(([name, value]) => `${name} ${percent.format(value / total)}`)
		.join(" · ");
}

const BUTTON = "inline-flex h-9 min-w-28 items-center justify-center rounded-xs border px-3 text-14 font-medium transition-[background-color]";

/**
 * PRD 5.7 error card for a run that produced no drawing. Actions come from errors.ts. With no cached result to fall
 * back to, "use cached" leads to the presets, the same place "pick preset" does, so it is shown once.
 * When Architect failed after Scout, the card keeps Scout's survey and any Auditor review (5.5, 5.7).
 */
export function ErrorCard({ run, lang, onRetry }: { run: RepoRun; lang: Lang; onRetry: () => void }) {
	const code = run.error!;
	const recovery = recoveryFor(code);
	const left = useCountdown(recovery.countdown || recovery.actions.includes("wait") ? run.retryAfterSec : null);
	const seconds = left ?? run.retryAfterSec ?? 0;
	const failed = STAGES.filter((stage) => ["failed", "timeout"].includes(run.stages[stage].status));
	const actions = [...new Set(recovery.actions.map((action): RecoveryAction => (action === "use_cached" ? "pick_preset" : action)))];
	const scout = run.scout;

	return (
		<section role="alert" className="pointer-events-auto w-[480px] max-w-full rounded-xs border border-node-border bg-sheet p-6 max-sm:p-4">
			<p className="flex items-center gap-2 font-mono text-11 text-ink-3">
				<TriangleAlert aria-hidden className="size-3.5 text-pen-auditor" />
				{code}
			</p>
			<h2 className="mt-2 text-20 font-semibold tracking-title text-ink-1">{t("failure.title", {}, lang)}</h2>
			<p className="mt-2 text-14 text-ink-2 tabular-nums">{t(recovery.message, { seconds }, lang)}</p>

			{failed.length > 0 && (
				<ul className="mt-4 space-y-1 font-mono text-12">
					{failed.map((stage) => (
						<li key={stage} className="flex items-center gap-2">
							<CrewMark stage={stage} />
							<span className="font-sans text-14 text-ink-1">{CREW[stage].name}</span>
							<span className="text-pen-auditor">{t(`titleblock.status.${run.stages[stage].status as "failed" | "timeout"}`, {}, lang)}</span>
							<span className="text-ink-3">{shortAddress(run.stages[stage].agentAddress)}</span>
						</li>
					))}
				</ul>
			)}

			{scout && (
				<div className="mt-4 border-t border-hairline pt-4">
					<h3 className="text-12 text-ink-3">{t("failure.scout", {}, lang)}</h3>
					<p className="mt-1 font-mono text-12 text-ink-1">
						{scout.repo.fullName}@{scout.repo.commitSha.slice(0, 7)}
					</p>
					<p className="mt-1 text-12 text-ink-2 tabular-nums">
						{t("banners.coverage", { kept: formatNumber(scout.coverage.keptFiles, lang), total: formatNumber(scout.coverage.totalFiles, lang), excerpt: formatNumber(scout.coverage.excerptFiles, lang) }, lang)}
					</p>
					<p className="mt-1 font-mono text-11 text-ink-3">{languageShares(scout.languages, lang)}</p>
				</div>
			)}
			{run.audit && (
				<div className="mt-4">
					<h3 className="text-12 text-ink-3">{t("failure.auditor", {}, lang)}</h3>
					<AgentText text={run.audit.headline} className="mt-1 block text-14 text-ink-1" />
				</div>
			)}

			<div className="mt-6 flex flex-wrap gap-2">
				{actions.map((action) => {
					const label = t(actionKey(action), { seconds }, lang);
					if (action === "retry") {
						return (
							<button key={action} type="button" onClick={onRetry} disabled={seconds > 0 && recovery.countdown} className={`${BUTTON} border-ink-1 bg-ink-1 text-paper disabled:border-control-border disabled:bg-sheet disabled:text-ink-3`}>
								{label}
							</button>
						);
					}
					if (action === "wait") {
						return (
							<span key={action} className={`${BUTTON} border-control-border text-ink-3 tabular-nums`}>
								{label}
							</span>
						);
					}
					return (
						<a
							key={action}
							href={homeHref(lang)}
							onClick={(event) => {
								event.preventDefault();
								navigate(homeHref(lang));
							}}
							className={`${BUTTON} border-control-border bg-sheet text-ink-1 hover:bg-paper`}
						>
							{label}
						</a>
					);
				})}
			</div>
		</section>
	);
}
