import { PanelRightOpen, X } from "lucide-react";
import { motion } from "motion/react";
import { useEffect } from "react";
import type { GraphNode } from "../../lib/contract.gen";
import { t, type Lang } from "../../lib/i18n";
import type { PinnedRepo } from "../../lib/links";
import { AgentText } from "../AgentText";
import { FileChip } from "../drawer/FileChip";
import { usePrefersReducedMotion } from "../ui/use-reduced-motion";

export function isQuickPeekEscape(event: { defaultPrevented: boolean; key: string; target: EventTarget | null }): boolean {
	if (event.defaultPrevented || event.key !== "Escape") return false;
	if (typeof HTMLElement !== "undefined" && event.target instanceof HTMLElement && event.target.closest("[role='dialog']")) return false;
	return true;
}

/**
 * Compact in-map floating card anchored at the bottom of the drawing canvas when a module node is clicked while the
 * Detail drawer is closed. Surfaces all key files one level deeper without covering the architecture map.
 */
export function QuickPeek({
	node,
	layer,
	repo,
	lang,
	onInspectFile,
	onInspectModule,
	onClose,
}: {
	node: GraphNode;
	layer: number;
	repo: PinnedRepo | null;
	lang: Lang;
	onInspectFile: (path: string) => void;
	onInspectModule: () => void;
	onClose: () => void;
}) {
	const still = usePrefersReducedMotion();

	useEffect(() => {
		function onKeyDown(event: KeyboardEvent) {
			if (!isQuickPeekEscape(event)) return;
			event.preventDefault();
			onClose();
		}
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [onClose]);

	const fileCount = node.files.length === 1 ? t("drawing.filesOne", {}, lang) : t("drawing.files", { n: node.files.length }, lang);

	return (
		<motion.section
			aria-label={t("quickPeek.label", { name: node.label }, lang)}
			data-quick-peek=""
			initial={still ? false : { opacity: 0, y: 8 }}
			animate={{ opacity: 1, y: 0 }}
			transition={{ duration: 0.16, ease: "easeOut" }}
			className="pointer-events-auto w-full max-w-[640px] rounded-xs border border-node-border bg-sheet px-3.5 py-2.5"
		>
			<div className="flex items-center gap-2">
				<span className="shrink-0 rounded-xs border border-hairline px-1 font-mono text-11 leading-[14px] tracking-label text-ink-2">
					{t(`drawing.kind.${node.kind}`, {}, lang)}
				</span>
				<span className="shrink-0 font-mono text-11 text-ink-3 tabular-nums">{t("list.layer", { n: layer }, lang)}</span>
				<h2 className="min-w-0 flex-1 truncate text-14 font-semibold text-ink-1">{node.label}</h2>
				<button
					type="button"
					onClick={onInspectModule}
					className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-xs border border-ink-1 bg-ink-1 px-2.5 text-12 font-medium text-paper transition-opacity hover:opacity-90 max-sm:hidden"
				>
					<PanelRightOpen aria-hidden className="size-3.5 shrink-0" />
					{t("quickPeek.inspectAndAsk", {}, lang)}
				</button>
				<button
					type="button"
					aria-label={t("quickPeek.close", {}, lang)}
					onClick={onClose}
					className="relative grid size-7 shrink-0 place-items-center rounded-xs text-ink-3 transition-colors hover:text-ink-1 after:absolute after:-inset-1.5"
				>
					<X aria-hidden className="size-4" />
				</button>
			</div>

			<AgentText text={node.summary} className="mt-1 line-clamp-2 text-12 text-ink-2 max-sm:line-clamp-1" />

			<div className="mt-2 flex items-center justify-between gap-2">
				<span className="flex items-center gap-2">
					<span className="drawing-label">{t("drawer.keyFiles", {}, lang)}</span>
					<span className="font-mono text-11 text-ink-3 tabular-nums">{fileCount}</span>
				</span>
				<button
					type="button"
					onClick={onInspectModule}
					className="hidden h-8 shrink-0 items-center gap-1.5 rounded-xs border border-ink-1 bg-ink-1 px-2.5 text-12 font-medium text-paper transition-opacity hover:opacity-90 max-sm:inline-flex"
				>
					<PanelRightOpen aria-hidden className="size-3.5 shrink-0" />
					{t("quickPeek.inspectAndAsk", {}, lang)}
				</button>
			</div>

			{node.files.length > 0 ? (
				<ul className="mt-1.5 flex max-h-[76px] flex-wrap gap-1.5 overflow-y-auto overscroll-contain [scrollbar-width:thin]">
					{node.files.map((file) => (
						<li key={file.path} className="max-w-full">
							<FileChip file={file} repo={repo} lang={lang} onInspect={onInspectFile} />
						</li>
					))}
				</ul>
			) : (
				<p className="mt-1 text-12 text-ink-3">{t("drawer.none", {}, lang)}</p>
			)}
		</motion.section>
	);
}
