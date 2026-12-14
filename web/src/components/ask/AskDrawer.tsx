import { Drawer } from "@base-ui/react/drawer";
import { X } from "lucide-react";
import { useRef } from "react";
import type { Ask } from "../../lib/ask";
import type { Analysis } from "../../lib/contract.gen";
import type { RepoGraph } from "../../lib/graph";
import { t, type Lang } from "../../lib/i18n";
import { DRAWER_CLOSE, DRAWER_POPUP } from "../drawer/NodeDrawer";
import { AskComposer, AskConversation } from "./AskThread";

/**
 * Questions about the whole repository (PRD V2-01), opened from the drawing's header. It takes the node drawer's place
 * (right 440px, bottom sheet below 640px) and the two never show together, so the drawing keeps the same free area.
 * Not modal, like the node drawer: Esc or the close button shuts it, and the box has focus when it opens. Closed
 * mid-tour, focus is not handed back to the header's Ask button, where Space would only reopen it: the tour's keys
 * (Space plays or pauses, Esc exits) work at once, as after the node drawer.
 */
export function AskDrawer({
	open,
	returnFocus,
	ask,
	analysis,
	graph,
	lang,
	compact,
	onSelect,
	onClose,
}: {
	open: boolean;
	/** Back to the Ask button on close; not while the tour runs. */
	returnFocus: boolean;
	ask: Ask;
	analysis: Analysis;
	graph: RepoGraph;
	lang: Lang;
	compact: boolean;
	onSelect: (nodeId: string) => void;
	onClose: () => void;
}) {
	const input = useRef<HTMLTextAreaElement>(null);
	return (
		<Drawer.Root open={open} onOpenChange={(next) => !next && onClose()} modal={false} disablePointerDismissal swipeDirection={compact ? "down" : "right"}>
			<Drawer.Portal>
				<Drawer.Popup initialFocus={input} finalFocus={returnFocus} aria-label={t("ask.title", {}, lang)} className={DRAWER_POPUP}>
					<header className="flex shrink-0 items-start gap-3 border-b border-node-border px-5 py-4">
						<div className="min-w-0 flex-1">
							<Drawer.Title className="text-16 font-semibold text-ink-1">{t("ask.title", {}, lang)}</Drawer.Title>
							<p className="font-mono text-12 text-ink-3 [overflow-wrap:anywhere]">
								{analysis.repo.fullName}
								<span className="tabular-nums">@{analysis.repo.commitSha.slice(0, 7)}</span>
							</p>
						</div>
						<Drawer.Close aria-label={t("drawer.close", {}, lang)} className={DRAWER_CLOSE}>
							<X aria-hidden className="size-4" />
						</Drawer.Close>
					</header>
					<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-4 pb-6 [scrollbar-width:thin]">
						<AskConversation ask={ask} analysis={analysis} graph={graph} nodeId={null} lang={lang} onSelect={onSelect} />
					</div>
					<AskComposer ask={ask} nodeId={null} lang={lang} inputRef={input} />
				</Drawer.Popup>
			</Drawer.Portal>
		</Drawer.Root>
	);
}
