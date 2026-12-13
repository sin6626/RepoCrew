import { Info, TriangleAlert } from "lucide-react";
import { recoveryFor } from "../../lib/errors";
import { formatDateTime, formatNumber, t, type Lang } from "../../lib/i18n";
import type { RepoRun } from "../../lib/run";
import { useCountdown } from "../ui/use-countdown";

interface Banner {
	key: string;
	tone: "note" | "alert";
	text: string;
}

/** The language's name in the reader's language, via Intl.DisplayNames (English reads "English", Chinese reads its own word). */
function languageName(code: string, lang: Lang): string {
	return new Intl.DisplayNames(lang, { type: "language" }).of(code) ?? code;
}

/**
 * Notices over the top of the drawing. They float, so one appearing never pushes the canvas or its controls.
 * PRD 5.7 coverage and `stale`, a language that fell back (7.5), a refused rerun or switch with its wait (V1-08).
 */
export function Banners({ run, lang, treeRef }: { run: RepoRun; lang: Lang; treeRef: string | null }) {
	const left = useCountdown(run.error && run.map ? run.retryAfterSec : null);
	const banners: Banner[] = [];
	const coverage = (run.analysis?.scout ?? run.scout)?.coverage;

	if (treeRef) banners.push({ key: "tree", tone: "note", text: t("tour.treeRef", {}, lang) });
	if (coverage && (coverage.keptFiles < coverage.totalFiles || coverage.treeTruncated)) {
		const text = t("banners.coverage", { kept: formatNumber(coverage.keptFiles, lang), total: formatNumber(coverage.totalFiles, lang), excerpt: formatNumber(coverage.excerptFiles, lang) }, lang);
		banners.push({ key: "coverage", tone: "note", text: coverage.treeTruncated ? `${text} ${t("banners.truncated", {}, lang)}` : text });
	}
	if (run.stale && run.analysis) {
		banners.push({ key: "stale", tone: "note", text: t("banners.stale", { sha: run.analysis.repo.commitSha.slice(0, 7), time: formatDateTime(run.analysis.createdAt, lang) }, lang) });
	}
	// While another language loads, the old one stays on screen; only say so once the request has settled or is translating.
	if (run.analysis && run.analysis.lang !== lang && run.phase !== "resolving") {
		const names = { shown: languageName(run.analysis.lang, lang), wanted: languageName(lang, lang) };
		banners.push({ key: "lang", tone: "note", text: t(run.phase === "localizing" ? "banners.localizing" : "banners.fallback", names, lang) });
	}
	if (run.error && run.map) {
		const recovery = recoveryFor(run.error);
		banners.push({ key: "error", tone: "alert", text: t(recovery.message, { seconds: left ?? run.retryAfterSec ?? 0 }, lang) });
	}
	if (!banners.length) return null;

	return (
		<ul className="pointer-events-auto flex w-[400px] max-w-full flex-col gap-2">
			{banners.map((banner) => (
				<li key={banner.key} role={banner.tone === "alert" ? "alert" : "status"} className="flex gap-2 rounded-xs border border-hairline bg-sheet px-3 py-2 text-12 text-ink-1">
					<span className="flex h-[1lh] shrink-0 items-center">{banner.tone === "alert" ? <TriangleAlert aria-hidden className="size-3.5 text-pen-auditor" /> : <Info aria-hidden className="size-3.5 text-ink-3" />}</span>
					<span className="tabular-nums">{banner.text}</span>
				</li>
			))}
		</ul>
	);
}
