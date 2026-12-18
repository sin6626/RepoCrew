import { Drawer } from "@base-ui/react/drawer";
import { ArrowUpRight, Check, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { mergeExcerpts, type Ask } from "../../lib/ask";
import type { Analysis, GraphNode } from "../../lib/contract.gen";
import type { RepoGraph } from "../../lib/graph";
import { t, type Lang } from "../../lib/i18n";
import { fileUrl } from "../../lib/links";
import { AgentText } from "../AgentText";
import { AskComposer, AskConversation } from "../ask/AskThread";
import type { Revision } from "../revisions/numbering";
import { CodeExcerpt } from "./CodeExcerpt";
import { FileChip } from "./FileChip";
import { FileLink } from "./FileLink";

export const DRAWER_WIDTH = 440;
/** Below 640px: the bottom sheet's share of the viewport height (`max-sm:h-[62dvh]`). */
export const SHEET_HEIGHT = 0.62;
/** The drawer's sheet, shared by the node drawer and the repository question drawer, which take the same place. */
export const DRAWER_POPUP =
	"fixed top-24 right-0 bottom-0 z-40 flex w-[440px] flex-col border-l border-node-border bg-sheet transition-transform duration-[240ms] ease-out outline-none motion-reduce:transition-none data-[ending-style]:translate-x-full data-[starting-style]:translate-x-full max-sm:top-auto max-sm:left-0 max-sm:h-[62dvh] max-sm:w-full max-sm:border-t max-sm:border-l-0 max-sm:data-[ending-style]:translate-x-0 max-sm:data-[ending-style]:translate-y-full max-sm:data-[starting-style]:translate-x-0 max-sm:data-[starting-style]:translate-y-full";
export const DRAWER_CLOSE = "relative -mt-1 -mr-2 grid size-8 shrink-0 place-items-center rounded-xs text-ink-2 hover:text-ink-1 after:absolute after:-inset-1.5";

function NodeList({ ids, graph, onSelect, lang }: { ids: readonly string[]; graph: RepoGraph; onSelect: (nodeId: string) => void; lang: Lang }) {
	if (!ids.length) return <p className="text-14 text-ink-3">{t("drawer.none", {}, lang)}</p>;
	return (
		<ul className="flex flex-wrap gap-2">
			{ids.map((id) => (
				<li key={id}>
					<button
						type="button"
						onClick={() => onSelect(id)}
						className="rounded-xs border border-control-border bg-sheet px-2 py-1 text-12 text-ink-1 transition-[background-color] hover:bg-paper max-sm:min-h-11 max-sm:min-w-11"
					>
						{graph.nodes.find((node) => node.id === id)?.data.node.label ?? id}
					</button>
				</li>
			))}
		</ul>
	);
}

/**
 * Scrollable body of the Detail drawer: summary, top KEY FILES strip, upstream/downstream links, Auditor's notes,
 * full FILES code viewer, and module follow-up conversation. Exported for direct static rendering in tests.
 */
export function NodeDrawerBody({
	current,
	graph,
	analysis,
	revisions,
	ask,
	lang,
	selectedFile,
	onSelectFile,
	onSelectNode,
	fileRefs,
}: {
	current: GraphNode;
	graph: RepoGraph;
	analysis: Analysis | null;
	revisions: readonly Revision[];
	ask: Ask | null;
	lang: Lang;
	selectedFile: string | null;
	onSelectFile: (path: string) => void;
	onSelectNode: (nodeId: string) => void;
	fileRefs?: RefObject<Map<string, HTMLLIElement>>;
}) {
	const around = graph.neighborhood(current.id);
	const notes = revisions.filter(({ finding }) => finding.nodeIds?.includes(current.id));
	const repo = analysis?.repo ?? null;
	const history = ask?.history;
	const excerpts = useMemo(() => mergeExcerpts(analysis?.excerpts ?? [], history?.flatMap((turn) => turn.answer.excerpts ?? []) ?? []), [analysis, history]);

	return (
		<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-4 pb-8 [scrollbar-width:thin]">
			<AgentText text={current.summary} className="block text-14 text-ink-1" />

			{current.files.length > 0 && (
				<section aria-label={t("drawer.keyFiles", {}, lang)} data-key-files-strip="" className="mt-4">
					<h3 className="drawing-label">{t("drawer.keyFiles", {}, lang)}</h3>
					<ul className="mt-2 flex flex-wrap gap-1.5">
						{current.files.map((file) => (
							<li key={file.path} className="max-w-full">
								<FileChip file={file} repo={repo} lang={lang} active={selectedFile === file.path} onInspect={onSelectFile} />
							</li>
						))}
					</ul>
				</section>
			)}

			<div className="mt-6 grid grid-cols-2 gap-4">
				<section>
					<h3 className="drawing-label">{t("drawer.upstream", {}, lang)}</h3>
					<div className="mt-2">
						<NodeList ids={around.upstream} graph={graph} onSelect={onSelectNode} lang={lang} />
					</div>
				</section>
				<section>
					<h3 className="drawing-label">{t("drawer.downstream", {}, lang)}</h3>
					<div className="mt-2">
						<NodeList ids={around.downstream} graph={graph} onSelect={onSelectNode} lang={lang} />
					</div>
				</section>
			</div>

			{notes.length > 0 && (
				<section className="mt-6">
					{/* The heading names the Auditor: Chinese, Japanese and Korean keep its case. */}
					<h3 className="drawing-label [&:is(:lang(zh),:lang(ja),:lang(ko))]:normal-case">{t("drawer.findings", {}, lang)}</h3>
					<ul className="mt-2 space-y-3">
						{notes.map(({ finding, mark }) => (
							<li key={finding.id} className="grid grid-cols-[28px_1fr] gap-x-1">
								<span className="font-mono text-11 leading-5">
									{mark === null ? <Check aria-hidden className="size-3.5 text-approve-green" strokeWidth={3} /> : <span className="text-pen-auditor">△{mark}</span>}
								</span>
								<span className="min-w-0">
									<AgentText text={finding.title} className="block text-14 font-medium text-ink-1" />
									<AgentText text={finding.detail} className="mt-1 block text-12 text-ink-2" />
									{repo && finding.evidence.map((ref) => <FileLink key={`${ref.path}:${ref.startLine}-${ref.endLine}`} repo={repo} file={ref} />)}
								</span>
							</li>
						))}
					</ul>
				</section>
			)}

			<section className="mt-6">
				<h3 className="drawing-label">{t("drawer.files", {}, lang)}</h3>
				<ul className="mt-2 space-y-4">
					{current.files.map((file) => {
						const excerpt = excerpts.find((candidate) => candidate.path === file.path);
						const isActive = selectedFile === file.path;
						return (
							<li
								key={file.path}
								ref={(element) => {
									if (!fileRefs) return;
									if (element) fileRefs.current.set(file.path, element);
									else fileRefs.current.delete(file.path);
								}}
								data-file-path={file.path}
								data-active={isActive ? "true" : undefined}
								className={`scroll-mt-4 ${isActive ? "-ml-3 border-l-2 border-pen-scout pl-3" : ""}`}
							>
								<div className="flex items-start justify-between gap-3">
									<span className={`min-w-0 font-mono text-12 [overflow-wrap:anywhere] ${isActive ? "font-medium text-pen-scout" : "text-ink-1"}`}>{file.path}</span>
									{repo && (
										<a href={fileUrl(repo, file)} target="_blank" rel="noopener noreferrer" className="flex min-h-6 shrink-0 items-center gap-1 text-12 text-ink-2 hover:text-ink-1 max-sm:min-h-11">
											{t("drawer.openOnGitHub", {}, lang)}
											<ArrowUpRight aria-hidden className="size-3" />
										</a>
									)}
								</div>
								{excerpt ? (
									<div className={`mt-2 -mx-5 border-y ${isActive ? "border-pen-scout" : "border-hairline"}`}>
										<CodeExcerpt excerpt={excerpt} cited={graph.citedLines(file.path)} />
									</div>
								) : (
									<p className="mt-1 text-12 text-ink-3">{t("drawer.notRead", {}, lang)}</p>
								)}
							</li>
						);
					})}
				</ul>
			</section>

			{ask && analysis && (
				<section className="mt-8">
					<h3 className="drawing-label">{t("ask.aboutNode", {}, lang)}</h3>
					<div className="mt-2">
						<AskConversation ask={ask} analysis={analysis} graph={graph} nodeId={current.id} lang={lang} onSelect={onSelectNode} />
					</div>
				</section>
			)}
		</div>
	);
}

/**
 * The node's detail drawing (V1-04, 6.6): a Base UI Drawer, 440px on the right and a bottom sheet below 640px. It is
 * not modal, so the drawing stays live: clicking another node swaps the content, Esc or the close button shuts it.
 * Sections are grouped by spacing only. Every link is built from a path with `fileUrl()`; every agent text is plain.
 * Once the analysis is in, the drawer also takes follow-up questions about the node (PRD V2-01): the conversation ends
 * the scrolling content, the composer stays at the bottom, and files Scout read for an answer join the code previews.
 */
export function NodeDrawer({
	node,
	graph,
	analysis,
	revisions,
	ask,
	lang,
	compact,
	returnFocus,
	activeFile = null,
	fileFocusSeq = 0,
	onSelect,
	onClose,
}: {
	node: GraphNode | null;
	graph: RepoGraph;
	analysis: Analysis | null;
	revisions: readonly Revision[];
	/** Follow-up questions; `null` until the analysis exists. */
	ask: Ask | null;
	lang: Lang;
	compact: boolean;
	/**
	 * Back to what opened it on close; not while the tour runs, where a revision row or a node would take the next Space
	 * (reopening the drawer) instead of the tour (play or pause).
	 */
	returnFocus: boolean;
	/** Key file path to focus and scroll to when opening from Quick Peek or List view. */
	activeFile?: string | null;
	/** Monotonic counter so re-clicking the same file chip scrolls to it again. */
	fileFocusSeq?: number;
	onSelect: (nodeId: string) => void;
	onClose: () => void;
}) {
	// Keep the last node on screen while the drawer slides out.
	const shown = useRef<GraphNode | null>(null);
	if (node) shown.current = node;
	const current = node ?? shown.current;

	const [selectedFile, setSelectedFile] = useState<string | null>(activeFile);
	const [scrollRequest, setScrollRequest] = useState(0);
	const fileRefs = useRef(new Map<string, HTMLLIElement>());

	useEffect(() => {
		setSelectedFile(activeFile);
		if (activeFile && node) setScrollRequest((seq) => seq + 1);
	}, [node?.id, activeFile, fileFocusSeq]);

	const handleSelectFile = useCallback((path: string) => {
		setSelectedFile(path);
		setScrollRequest((seq) => seq + 1);
	}, []);

	useEffect(() => {
		if (!node || !selectedFile || scrollRequest === 0) return;
		const frame = requestAnimationFrame(() => {
			const target = fileRefs.current.get(selectedFile);
			if (!target) return;
			const reduced = typeof window !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
			target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
		});
		return () => cancelAnimationFrame(frame);
	}, [node, selectedFile, scrollRequest]);

	return (
		<Drawer.Root open={node !== null} onOpenChange={(open) => !open && onClose()} modal={false} disablePointerDismissal swipeDirection={compact ? "down" : "right"}>
			<Drawer.Portal>
				<Drawer.Popup
					aria-label={current ? t("drawer.title", { name: current.label }, lang) : undefined}
					finalFocus={returnFocus}
					className={DRAWER_POPUP}
				>
					{current && (
						<>
							<header className="flex shrink-0 items-start gap-3 border-b border-node-border px-5 py-4">
								<span className="mt-1 rounded-xs border border-hairline px-1 font-mono text-11 leading-[14px] tracking-label text-ink-2">{t(`drawing.kind.${current.kind}`, {}, lang)}</span>
								<Drawer.Title className="min-w-0 flex-1 text-16 font-semibold text-ink-1 [overflow-wrap:anywhere]">{t("drawer.title", { name: current.label }, lang)}</Drawer.Title>
								<Drawer.Close aria-label={t("drawer.close", {}, lang)} className={DRAWER_CLOSE}>
									<X aria-hidden className="size-4" />
								</Drawer.Close>
							</header>

							<NodeDrawerBody
								current={current}
								graph={graph}
								analysis={analysis}
								revisions={revisions}
								ask={ask}
								lang={lang}
								selectedFile={selectedFile}
								onSelectFile={handleSelectFile}
								onSelectNode={onSelect}
								fileRefs={fileRefs}
							/>

							{/* A new node starts a new question: Architect again, an empty box. */}
							{ask && analysis && <AskComposer key={current.id} ask={ask} nodeId={current.id} lang={lang} />}
						</>
					)}
				</Drawer.Popup>
			</Drawer.Portal>
		</Drawer.Root>
	);
}
