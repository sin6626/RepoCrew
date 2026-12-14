import { ArrowUpRight, MessageCircleQuestion, MessageSquare, RotateCw, Route } from "lucide-react";
import { t, type Lang } from "../../lib/i18n";
import { ASI_ONE_CHAT_URL, chatPrompt } from "../../lib/links";
import type { Phase, RepoRun } from "../../lib/run";
import { SharePopover } from "../share/SharePopover";
import { CopyButton } from "../ui/copy-button";
import { Tooltip } from "../ui/tooltip";
import { useCountdown } from "../ui/use-countdown";

const BUSY: readonly Phase[] = ["resolving", "scouting", "analyzing", "localizing"];
// Text from 1024px up, icon-only below; each button keeps one width in every state and language. The ASI:One link, the
// longest label, shows its text from 1280px up, so at 1024px the drawing's name keeps its room in every language.
const BUTTON =
	"relative inline-flex h-8 shrink-0 items-center justify-center gap-2 rounded-xs border border-control-border bg-sheet px-2 text-14 text-ink-1 transition-[background-color] hover:bg-paper after:absolute after:-inset-1.5 disabled:text-ink-3 disabled:hover:bg-sheet";
const ACTION = `${BUTTON} max-lg:w-8 max-lg:px-0`;
const ACTION_XL = `${BUTTON} max-xl:w-8 max-xl:px-0`;

/** The drawing's header strip: `fullName@sha`, replay or live, and the page actions (V1-05, V1-07, V1-08, V2-01 to V2-04). */
export function DrawingHeader({
	run,
	owner,
	repo,
	lang,
	tourReady,
	touring,
	onStartTour,
	asking,
	onAsk,
}: {
	run: RepoRun;
	owner: string;
	repo: string;
	lang: Lang;
	tourReady: boolean;
	touring: boolean;
	onStartTour: () => void;
	/** The repository question drawer is open; the button opens and closes it. */
	asking: boolean;
	onAsk: () => void;
}) {
	const meta = run.analysis?.repo ?? run.scout?.repo ?? null;
	const busy = BUSY.includes(run.phase);
	// V1-08: after a rate-limit refusal the button waits out `retryAfterSec`; another click would only be refused again.
	const wait = useCountdown(run.error === "client_rate_limited" ? run.retryAfterSec : null);
	const rerun = t("page.rerun", {}, lang);
	const start = t("guide.start", {}, lang);
	const chat = t("page.chat", {}, lang);
	const askLabel = t("ask.open", {}, lang);
	const prompt = chatPrompt(meta?.owner ?? owner, meta?.name ?? repo);

	return (
		// One 48px row from 640px up. Narrower, the name and status take the first row whole and the actions the second,
		// so the drawing's name is never cut.
		<div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 bg-paper px-4 py-2 shadow-[inset_0_-1px_0_var(--hairline)] sm:h-12 sm:flex-nowrap sm:px-6 sm:py-0">
			<h1 className="min-w-0 font-mono text-14 text-ink-1 [overflow-wrap:anywhere] sm:truncate">
				{meta?.fullName ?? `${owner}/${repo}`}
				{meta && <span className="text-ink-3 tabular-nums">@{meta.commitSha.slice(0, 7)}</span>}
			</h1>
			<span className="drawing-label shrink-0">{t(`tour.phase.${run.phase}`, {}, lang)}</span>
			<div className="ml-auto flex shrink-0 items-center gap-3 max-sm:basis-full max-sm:justify-end">
				<Tooltip label={start}>
					<button type="button" aria-label={start} disabled={!tourReady || touring} onClick={onStartTour} className={`${ACTION} lg:min-w-28`}>
						<Route aria-hidden className="size-4 shrink-0" />
						<span className="max-lg:sr-only">{start}</span>
					</button>
				</Tooltip>
				<Tooltip label={askLabel}>
					<button type="button" aria-label={askLabel} aria-haspopup="dialog" aria-expanded={asking} disabled={!run.analysis} onClick={onAsk} className={`${ACTION} aria-expanded:bg-paper`}>
						<MessageCircleQuestion aria-hidden className="size-4 shrink-0" />
						<span className="max-lg:sr-only">{askLabel}</span>
					</button>
				</Tooltip>
				<SharePopover analysis={run.analysis} lang={lang} className={`${ACTION} data-[popup-open]:bg-paper`} labelClassName="max-lg:sr-only" returnFocus={!touring} />
				<Tooltip label={rerun}>
					<button type="button" aria-label={rerun} disabled={busy || Boolean(wait)} onClick={run.rerun} className={`${ACTION} lg:min-w-28`}>
						<RotateCw aria-hidden className="size-4 shrink-0" />
						<span className="max-lg:sr-only">{rerun}</span>
					</button>
				</Tooltip>
				<Tooltip label={chat}>
					<a href={ASI_ONE_CHAT_URL} target="_blank" rel="noreferrer" aria-label={chat} className={ACTION_XL}>
						<MessageSquare aria-hidden className="size-4 shrink-0" />
						<span className="max-xl:sr-only">{chat}</span>
						<ArrowUpRight aria-hidden className="size-3 shrink-0 text-ink-3 max-xl:hidden" />
					</a>
				</Tooltip>
				<CopyButton text={prompt} label={t("page.copyPromptTip", { prompt }, lang)} copiedLabel={t("page.copied", {}, lang)} className={ACTION}>
					<span className="max-lg:sr-only">{t("page.copyPrompt", {}, lang)}</span>
				</CopyButton>
			</div>
		</div>
	);
}
