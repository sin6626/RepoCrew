import { ArrowUpRight, FileCode2 } from "lucide-react";
import type { FileRef } from "../../lib/contract.gen";
import { t, type Lang } from "../../lib/i18n";
import { fileUrl, type PinnedRepo } from "../../lib/links";

/**
 * Interactive key-file chip: clicking the filename inspects the file inside the Detail drawer; the companion external
 * link opens the same path at the pinned commit on GitHub. Uses two sibling controls rather than nested interactive tags.
 */
export function FileChip({
	file,
	repo,
	lang,
	active = false,
	onInspect,
}: {
	file: FileRef;
	repo: PinnedRepo | null;
	lang: Lang;
	active?: boolean;
	onInspect: (path: string) => void;
}) {
	return (
		<span
			className={`inline-flex max-w-full items-stretch overflow-hidden rounded-xs border font-mono text-12 transition-[border-color,box-shadow] ${
				active ? "border-ink-1 bg-paper font-medium shadow-[0_0_0_1px_var(--ink-1)]" : "border-control-border bg-paper"
			}`}
		>
			<button
				type="button"
				aria-pressed={active || undefined}
				title={file.path}
				onClick={() => onInspect(file.path)}
				className="flex min-w-0 items-center gap-1.5 px-2 py-1 text-left text-ink-1 transition-[background-color] hover:bg-sheet max-sm:min-h-8"
			>
				<FileCode2 aria-hidden className="size-3 shrink-0 text-pen-scout" />
				<span className="truncate">{file.path}</span>
			</button>
			{repo && (
				<a
					href={fileUrl(repo, file)}
					target="_blank"
					rel="noopener noreferrer"
					aria-label={t("drawer.openFileOnGitHub", { path: file.path }, lang)}
					title={t("drawer.openOnGitHub", {}, lang)}
					className="grid shrink-0 place-items-center border-l border-hairline px-1.5 text-ink-3 transition-[background-color,color] hover:bg-sheet hover:text-ink-1 max-sm:min-w-8"
				>
					<ArrowUpRight aria-hidden className="size-3" />
				</a>
			)}
		</span>
	);
}
