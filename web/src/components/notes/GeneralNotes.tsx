import { motion, useReducedMotion } from "motion/react";
import { useLayoutEffect, useRef, useState } from "react";
import { formatSeconds, t, type Lang } from "../../lib/i18n";
import type { RepoRun, StageName } from "../../lib/run";
import { AgentText } from "../AgentText";
import { CrewMark } from "../titleblock/crew";

const SPEECH = { type: "spring", visualDuration: 0.3, bounce: 0.1 } as const;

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
 * expert's mark, with the elapsed time after the sentence. Entry motion only while live (P7).
 * A standard run (two lines per expert) fits whole on desktop. Anything longer scrolls inside the column, which
 * follows the newest line and fades its top edge only while lines are really hidden above: never a hard cut.
 * Below 640px only the newest line shows, whole, so the column never covers the drawing.
 */
export function GeneralNotes({ run, lang }: { run: RepoRun; lang: Lang }) {
	const lines = linesOf(run);
	// Reduced motion: a live line simply appears (MotionConfig drops the rise but would keep the fade).
	const still = useReducedMotion();
	const enter = run.isLive && !still;
	const list = useRef<HTMLOListElement>(null);
	const [hiddenAbove, setHiddenAbove] = useState(false);
	const content = `${lang}|${lines.map((line) => line.key).join()}`;

	// Measured, not guessed from the line count: wrapping decides the height.
	useLayoutEffect(() => {
		const element = list.current;
		if (!element) return;
		element.scrollTop = element.scrollHeight;
		setHiddenAbove(element.scrollTop > 0);
	}, [content]);

	if (!lines.length) return null;
	return (
		// 480px from 1024px up (the error card's width): fewer wrapped lines, so a full run ends above the drawing.
		<section aria-label={t("notes.title", {}, lang)} className="pointer-events-auto w-[400px] max-w-full bg-paper px-3 py-2 lg:w-[480px]">
			<h2 className="drawing-label">{t("notes.title", {}, lang)}</h2>
			<ol
				ref={list}
				aria-live={run.isLive ? "polite" : undefined}
				onScroll={(event) => setHiddenAbove(event.currentTarget.scrollTop > 0)}
				className={`mt-1 overflow-y-auto overscroll-contain [scrollbar-width:thin] sm:max-h-[min(360px,40vh)] max-sm:[&>li:not(:last-child)]:hidden ${
					hiddenAbove ? "sm:[mask-image:linear-gradient(to_bottom,transparent,black_32px)]" : ""
				}`}
			>
				{lines.map((line, index) => (
					<motion.li
						key={line.key}
						initial={enter ? { opacity: 0, y: 4 } : false}
						animate={{ opacity: 1, y: 0 }}
						transition={SPEECH}
						className="grid grid-cols-[20px_10px_1fr] items-start gap-x-2 py-1"
					>
						<span className="font-mono text-11 leading-5 text-ink-3 tabular-nums">{index + 1}.</span>
						<span className="flex h-5 items-center">{line.stage !== "run" && <CrewMark stage={line.stage} />}</span>
						<span className="text-14 leading-5">
							<AgentText text={line.text} className={line.alert ? "text-pen-auditor" : "text-ink-1"} />
							{line.elapsedMs !== null && <span className="ml-2 font-mono text-11 whitespace-nowrap text-ink-3 tabular-nums">{formatSeconds(line.elapsedMs, lang)}</span>}
						</span>
					</motion.li>
				))}
			</ol>
		</section>
	);
}
