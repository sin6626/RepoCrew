import { Popover } from "@base-ui/react/popover";
import { Check, Copy, Share2 } from "lucide-react";
import { useEffect, useRef } from "react";
import type { Analysis } from "../../lib/contract.gen";
import { formatNumber, t, type Lang } from "../../lib/i18n";
import { badgeMarkdown, shareUrl, SUMMARY_MAX_CHARS, summaryMarkdown } from "../../lib/share";
import { Tooltip } from "../ui/tooltip";
import { useCopy } from "../ui/use-copy";

/**
 * One copy action. The whole row is the button; on success its second line reads "Copied" in the same line box, so
 * nothing moves. If the browser refuses the clipboard, the text appears selected below for a manual copy.
 */
function CopyRow({ label, detail, text, lang }: { label: string; detail: string; text: string; lang: Lang }) {
	const [status, copy] = useCopy();
	const fallback = useRef<HTMLTextAreaElement>(null);
	useEffect(() => {
		if (status !== "failed") return;
		fallback.current?.focus();
		fallback.current?.select();
	}, [status]);
	return (
		<li>
			<button type="button" onClick={() => copy(text)} className="flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left transition-[background-color] hover:bg-paper focus-visible:outline-offset-[-2px]">
				<span className="min-w-0 flex-1">
					<span className="block text-14 text-ink-1">{label}</span>
					<span className={`block truncate font-mono text-11 ${status === "copied" ? "text-approve-green" : "text-ink-3"}`}>{status === "copied" ? t("page.copied", {}, lang) : detail}</span>
				</span>
				{status === "copied" ? <Check aria-hidden className="size-4 shrink-0 text-approve-green" /> : <Copy aria-hidden className="size-4 shrink-0 text-ink-2" />}
				<span aria-live="polite" className="sr-only">
					{status === "copied" ? t("page.copied", {}, lang) : ""}
				</span>
			</button>
			{status === "failed" && (
				<div className="px-3 pb-3">
					<p role="alert" className="text-12 text-pen-auditor">
						{t("sharing.failed", {}, lang)}
					</p>
					<textarea
						ref={fallback}
						readOnly
						value={text}
						aria-label={label}
						onFocus={(event) => event.currentTarget.select()}
						className="mt-1 h-24 w-full resize-none rounded-xs border border-control-border bg-paper p-2 font-mono text-11 text-ink-1"
					/>
				</div>
			)}
		</li>
	);
}

/** Built only while the popover is open: the summary walks the whole analysis. */
function ShareRows({ analysis, lang }: { analysis: Analysis; lang: Lang }) {
	const link = shareUrl(analysis.repo, lang, analysis.repo.commitSha, window.location.origin);
	const badge = badgeMarkdown(analysis.repo);
	const summary = summaryMarkdown(analysis, lang);
	return (
		<ul className="py-1">
			<CopyRow label={t("sharing.link", {}, lang)} detail={link.replace(/^https?:\/\//, "")} text={link} lang={lang} />
			<CopyRow label={t("sharing.badge", {}, lang)} detail={badge} text={badge} lang={lang} />
			<CopyRow
				label={t("sharing.summary", {}, lang)}
				detail={t("sharing.summaryLength", { n: formatNumber(summary.length, lang), max: formatNumber(SUMMARY_MAX_CHARS, lang) }, lang)}
				text={summary}
				lang={lang}
			/>
		</ul>
	);
}

/**
 * Share, in the drawing's header (PRD V2-02 to V2-04): copy the share link with this `lang` and `sha`, the README
 * badge Markdown, and the architecture summary. Disabled until the analysis exists.
 */
export function SharePopover({
	analysis,
	lang,
	className,
	labelClassName,
	returnFocus,
}: {
	analysis: Analysis | null;
	lang: Lang;
	className: string;
	labelClassName: string;
	/** Back to the Share button on close; not while the tour runs, where Space on it would reopen the popover. */
	returnFocus: boolean;
}) {
	const label = t("sharing.open", {}, lang);
	return (
		<Popover.Root>
			<Tooltip label={label}>
				<Popover.Trigger disabled={!analysis} aria-label={label} className={className}>
					<Share2 aria-hidden className="size-4 shrink-0" />
					<span className={labelClassName}>{label}</span>
				</Popover.Trigger>
			</Tooltip>
			<Popover.Portal>
				<Popover.Positioner side="bottom" align="end" sideOffset={8} collisionPadding={16} className="z-50">
					<Popover.Popup finalFocus={returnFocus} className="w-[360px] max-w-[calc(100vw-32px)] rounded-xs border border-node-border bg-sheet transition-opacity duration-100 outline-none data-[ending-style]:opacity-0 data-[starting-style]:opacity-0">
						<Popover.Title className="drawing-label border-b border-hairline px-3 pt-3 pb-2">{t("sharing.title", {}, lang)}</Popover.Title>
						{analysis && <ShareRows analysis={analysis} lang={lang} />}
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}
