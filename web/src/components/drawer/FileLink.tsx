import { ArrowUpRight } from "lucide-react";
import type { FileRef } from "../../lib/contract.gen";
import { fileUrl, lineAnchor, type PinnedRepo } from "../../lib/links";

/** `path:12–30 ↗`, linked to the analyzed commit on GitHub. Only `fileUrl()` builds the address (PRD V7). */
export function FileLink({ repo, file }: { repo: PinnedRepo; file: FileRef }) {
	return (
		<a href={fileUrl(repo, file)} target="_blank" rel="noreferrer" className="flex min-h-6 items-center gap-1 font-mono text-11 text-ink-2 hover:text-ink-1 max-sm:min-h-11">
			<span className="[overflow-wrap:anywhere]">
				{file.path}
				{lineAnchor(file).replace("#L", ":").replace("-L", "–")}
			</span>
			<span className="flex h-[1lh] shrink-0 items-center">
				<ArrowUpRight aria-hidden className="size-3" />
			</span>
		</a>
	);
}
