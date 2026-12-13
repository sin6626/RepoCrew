import { motion } from "motion/react";
import { formatSeconds, t, type Lang } from "../../lib/i18n";
import type { RepoRun, StageName } from "../../lib/run";
import { AgentText } from "../AgentText";
import { CrewMark } from "../titleblock/crew";

const SPEECH = { type: "spring", visualDuration: 0.3, bounce: 0.1 } as const;
// The column keeps a fixed height; past this many lines the oldest fade out at the top (6.6).
const VISIBLE = 6;

interface Line {
	key: string;
	stage: StageName | "run";
	text: string;
	elapsedMs: number | null;
	alert: boolean;
}

/** A live run's own lines; a replay has no events, so it shows each finished stage's real headline instead. */
function linesOf(run: RepoRun): Line[] {
	if (run.notes.length) {
		return run.notes.map((note) => ({ key: String(note.seq), stage: note.stage, text: note.line, elapsedMs: note.elapsedMs, alert: note.status === "failed" || note.status === "timeout" }));
	}
	const lines: Line[] = [];
	if (run.map) lines.push({ key: "map", stage: "architect", text: run.map.headline, elapsedMs: null, alert: false });
	if (run.audit) lines.push({ key: "audit", stage: "auditor", text: run.audit.headline, elapsedMs: null, alert: false });
	return lines;
}

/**
 * GENERAL NOTES, top-left and away from every control (6.6). Lines are numbered in order, each led by its
 * expert's mark, in Railway's log format with the elapsed time right-aligned. Entry motion only while live (P7).
 * Below 640px only the newest line shows, whole, so the column never covers the drawing.
 */
export function GeneralNotes({ run, lang }: { run: RepoRun; lang: Lang }) {
	const lines = linesOf(run);
	if (!lines.length) return null;
	const overflowing = lines.length > VISIBLE;
	return (
		<section aria-label={t("notes.title", {}, lang)} className="pointer-events-auto w-[400px] max-w-full bg-paper px-3 py-2">
			<h2 className="drawing-label">{t("notes.title", {}, lang)}</h2>
			<ol
				aria-live={run.isLive ? "polite" : undefined}
				className={`mt-1 flex max-h-[240px] flex-col justify-end overflow-hidden max-sm:[&>li:not(:last-child)]:hidden ${overflowing ? "sm:[mask-image:linear-gradient(to_bottom,transparent,black_40px)]" : ""}`}
			>
				{lines.map((line, index) => (
					<motion.li
						key={line.key}
						initial={run.isLive ? { opacity: 0, y: 4 } : false}
						animate={{ opacity: 1, y: 0 }}
						transition={SPEECH}
						className="grid shrink-0 grid-cols-[20px_10px_1fr_auto] items-start gap-x-2 py-0.5"
					>
						<span className="font-mono text-11 leading-5 text-ink-3 tabular-nums">{index + 1}.</span>
						<span className="flex h-5 items-center">{line.stage !== "run" && <CrewMark stage={line.stage} />}</span>
						<AgentText text={line.text} className={`text-14 leading-5 ${line.alert ? "text-pen-auditor" : "text-ink-1"}`} />
						<span className="font-mono text-11 leading-5 text-ink-3 tabular-nums">{line.elapsedMs === null ? "" : formatSeconds(line.elapsedMs, lang)}</span>
					</motion.li>
				))}
			</ol>
		</section>
	);
}
