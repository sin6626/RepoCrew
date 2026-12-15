import { formatSeconds, t, type Lang } from "../../lib/i18n";
import { STAGES, type Phase, type RepoRun, type StageView } from "../../lib/run";
import { CREW, CrewMark } from "../titleblock/crew";

const LIVE: readonly Phase[] = ["scouting", "analyzing", "localizing"];

function stageText(view: StageView, lang: Lang): string {
	switch (view.status) {
		case "started":
			return t("status.working", {}, lang);
		case "done":
			return view.durationMs === null ? t("status.done", {}, lang) : formatSeconds(view.durationMs, lang);
		case "failed":
		case "timeout":
		case "skipped":
			return t(`titleblock.status.${view.status}`, {}, lang);
		default:
			return t("titleblock.status.pending", {}, lang);
	}
}

/**
 * Until a run has a drawing: what the crew is doing right now, in words, with each expert's real state. Shown for a
 * run this page follows (P7: a replay has nothing in progress) and while a retry is being sent, so a cold start or a
 * retry never leaves an empty sheet without a word.
 */
export function RunStatus({ run, lang }: { run: RepoRun; lang: Lang }) {
	const retrying = run.phase === "failed" && run.error === null;
	if (run.map || !(retrying || (run.isLive && LIVE.includes(run.phase)))) return null;
	const doing = retrying ? "retrying" : (run.phase as "scouting" | "analyzing" | "localizing");
	return (
		<section role="status" className="pointer-events-auto w-[400px] max-w-full rounded-xs border border-node-border bg-sheet p-3 lg:w-[480px]">
			<h2 className="text-14 leading-5 font-semibold text-ink-1">{t(`status.${doing}`, {}, lang)}</h2>
			{!retrying && (
				<ol className="mt-2 grid grid-cols-3 gap-2 border-t border-hairline pt-2">
					{STAGES.map((stage) => {
						const view = run.stages[stage];
						return (
							<li key={stage} data-status={view.status} className="min-w-0">
								<span className="flex items-center gap-1.5 text-14 text-ink-1">
									<CrewMark stage={stage} />
									{CREW[stage].name}
								</span>
								<span className={`block truncate font-mono text-12 tabular-nums ${view.status === "started" ? "text-ink-1" : view.status === "failed" || view.status === "timeout" ? "text-pen-auditor" : "text-ink-3"}`}>{stageText(view, lang)}</span>
							</li>
						);
					})}
				</ol>
			)}
			<p className="mt-2 text-12 text-ink-3">{t(retrying ? "status.retryHint" : "status.hint", {}, lang)}</p>
		</section>
	);
}
