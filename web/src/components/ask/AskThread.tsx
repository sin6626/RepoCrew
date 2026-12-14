import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import { ArrowUp, ChevronDown, Square } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { ASK_HISTORY_TURNS, type Ask, type AskAgent, type AskInput } from "../../lib/ask";
import type { Analysis, Excerpt } from "../../lib/contract.gen";
import { recoveryFor } from "../../lib/errors";
import type { RepoGraph } from "../../lib/graph";
import { t, type Lang } from "../../lib/i18n";
import { STAGES } from "../../lib/run";
import { AgentText } from "../AgentText";
import { CodeExcerpt } from "../drawer/CodeExcerpt";
import { FileLink } from "../drawer/FileLink";
import { CREW, CrewMark } from "../titleblock/crew";
import { useCountdown } from "../ui/use-countdown";

// The checked expert is underlined in its own pen (6.6), like Stately's 2px current-state stroke: no fill change.
const PEN_BAR: Record<AskAgent, string> = {
	scout: "data-[checked]:after:bg-pen-scout",
	architect: "data-[checked]:after:bg-pen-architect",
	auditor: "data-[checked]:after:bg-pen-auditor",
};
const TOGGLE = "relative rounded-xs px-2 text-12 text-ink-2 transition-[background-color] hover:bg-paper aria-pressed:bg-paper aria-pressed:text-ink-1 max-sm:min-h-11 sm:h-6";

/** One question and what came back, led by the expert's mark like a line of the general notes. */
function Turn({ agent, question, where, children }: { agent: AskAgent; question: string; where: ReactNode; children: ReactNode }) {
	return (
		<li className="grid grid-cols-[16px_1fr] gap-x-2">
			<span className="flex h-5 items-center">
				<CrewMark stage={agent} />
			</span>
			<div className="min-w-0">
				<p className="flex flex-wrap items-center gap-x-2 text-12 leading-5 text-ink-3">
					<span className="font-medium text-ink-2">{CREW[agent].name}</span>
					{where}
				</p>
				<p className="text-14 font-medium whitespace-pre-wrap text-ink-1 [overflow-wrap:anywhere]">{question}</p>
				{children}
			</div>
		</li>
	);
}

/** A file Scout read for an answer: its path toggles the highlighted excerpt (lazy Shiki, no WASM, CSS-only theming). */
function ReadExcerpt({ excerpt, cited }: { excerpt: Excerpt; cited: readonly number[] }) {
	const [open, setOpen] = useState(false);
	return (
		<li>
			<button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-6 items-center gap-1 text-left font-mono text-11 text-ink-2 hover:text-ink-1 max-sm:min-h-11">
				<span className="[overflow-wrap:anywhere]">
					{excerpt.path}:{excerpt.startLine}–{excerpt.endLine}
				</span>
				<ChevronDown aria-hidden className={`size-3 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
			</button>
			{open && (
				<div className="mt-1 mb-2 border-y border-hairline">
					<CodeExcerpt excerpt={excerpt} cited={cited} />
				</div>
			)}
		</li>
	);
}

/**
 * The follow-up conversation of this tab (PRD V2-01): the last 6 turns about this commit and the question in flight.
 * In a node's drawer it shows that node's turns or all of them; the repository drawer shows all, each with its node.
 */
export function AskConversation({
	ask,
	analysis,
	graph,
	nodeId,
	lang,
	onSelect,
}: {
	ask: Ask;
	analysis: Analysis;
	graph: RepoGraph;
	/** The node this drawer is about; `null` for the whole repository. */
	nodeId: string | null;
	lang: Lang;
	onSelect: (nodeId: string) => void;
}) {
	const [scope, setScope] = useState<"node" | "all">("node");
	const onlyNode = nodeId !== null && scope === "node";
	const turns = onlyNode ? ask.history.filter((turn) => turn.nodeId === nodeId) : ask.history;
	const pending = ask.pending && (!onlyNode || ask.pending.nodeId === nodeId) ? ask.pending : null;
	const ofNode = nodeId === null ? 0 : ask.history.filter((turn) => turn.nodeId === nodeId).length;

	// Follow the question in flight as its answer streams in.
	const end = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		if (pending) end.current?.scrollIntoView({ block: "nearest" });
	}, [pending, pending?.streamingText]);

	const where = (id: string | null) => {
		if (id === null) return nodeId === null ? null : <span>{t("ask.wholeRepo", {}, lang)}</span>;
		if (id === nodeId) return null;
		const label = graph.nodes.find((node) => node.id === id)?.data.node.label ?? id;
		return (
			<button type="button" onClick={() => onSelect(id)} className="relative rounded-xs border border-hairline px-1 text-ink-2 hover:text-ink-1 after:absolute after:-inset-1.5 max-sm:after:-inset-y-3">
				{label}
			</button>
		);
	};

	return (
		<div>
			<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
				<p className="text-12 text-ink-3 tabular-nums">{t("ask.context", { n: Math.min(ask.history.length, ASK_HISTORY_TURNS), max: ASK_HISTORY_TURNS }, lang)}</p>
				{nodeId !== null && (
					<span className="flex gap-1">
						<button type="button" aria-pressed={scope === "node"} onClick={() => setScope("node")} className={TOGGLE}>
							{t("ask.thisNode", { n: ofNode }, lang)}
						</button>
						<button type="button" aria-pressed={scope === "all"} onClick={() => setScope("all")} className={TOGGLE}>
							{t("ask.all", { n: ask.history.length }, lang)}
						</button>
					</span>
				)}
			</div>

			{turns.length === 0 && !pending ? (
				<p className="mt-3 text-14 text-ink-3">{t(onlyNode ? "ask.emptyNode" : "ask.empty", {}, lang)}</p>
			) : (
				<ol className="mt-3 space-y-5">
					{turns.map((turn) => (
						<Turn key={turn.runId} agent={turn.agent} question={turn.question} where={where(turn.nodeId)}>
							<AgentText text={turn.answer.text} className="mt-1 block text-14 whitespace-pre-wrap text-ink-1" />
							{turn.answer.citations.length > 0 && (
								<ul aria-label={t("ask.sources", {}, lang)} className="mt-2">
									{turn.answer.citations.map((ref, index) => (
										<li key={index}>
											<FileLink repo={analysis.repo} file={ref} />
										</li>
									))}
								</ul>
							)}
							{turn.answer.excerpts?.length ? (
								<>
									<h4 className="mt-2 text-12 text-ink-3">{t("ask.read", {}, lang)}</h4>
									<ul>
										{turn.answer.excerpts.map((excerpt) => (
											<ReadExcerpt key={`${excerpt.path}:${excerpt.startLine}`} excerpt={excerpt} cited={graph.citedLines(excerpt.path)} />
										))}
									</ul>
								</>
							) : null}
						</Turn>
					))}
					{pending && (
						<Turn agent={pending.agent} question={pending.question} where={where(pending.nodeId)}>
							{pending.streamingText && <AgentText text={pending.streamingText} className="mt-1 block text-14 whitespace-pre-wrap text-ink-1" />}
							<p role="status" className="mt-1 text-12 text-ink-3">
								{t(pending.runId ? "ask.answering" : "ask.sending", { name: CREW[pending.agent].name }, lang)}
							</p>
						</Turn>
					)}
				</ol>
			)}
			<div ref={end} />
		</div>
	);
}

/**
 * Where a question is written: the expert (Architect by default), the text and Ask. While an answer streams, Ask
 * becomes Stop; after a rate-limit refusal it counts `retryAfterSec` down and every earlier answer stays.
 * Enter asks, Shift+Enter breaks the line, and an IME composition's Enter only commits the composition.
 */
export function AskComposer({ ask, nodeId, lang, inputRef }: { ask: Ask; nodeId: string | null; lang: Lang; inputRef?: RefObject<HTMLTextAreaElement | null> }) {
	const [agent, setAgent] = useState<AskAgent>("architect");
	const [draft, setDraft] = useState("");
	const last = useRef<AskInput | null>(null);
	const wait = useCountdown(ask.error === "client_rate_limited" ? ask.retryAfterSec : null);
	const busy = ask.pending !== null;

	function send(input: AskInput) {
		last.current = input;
		ask.ask(input);
	}
	function submit() {
		const question = draft.trim();
		if (!question || busy || wait) return;
		send({ question, agent, nodeId });
		setDraft("");
	}

	const limited = ask.error === "client_rate_limited";
	let problem: string | null = null;
	if (limited) problem = wait ? t("ask.wait", { seconds: wait }, lang) : null;
	else if (ask.error === "invalid_input") problem = t("ask.invalid", {}, lang);
	else if (ask.error) problem = t(recoveryFor(ask.error).message, { seconds: ask.retryAfterSec ?? "" }, lang);
	const retry = ask.error && !busy && last.current && recoveryFor(ask.error).actions.includes("retry") ? last.current : null;
	// Read out once: the countdown itself ticks only on screen, or a screen reader would repeat it every second.
	const announce = limited ? t("ask.wait", { seconds: ask.retryAfterSec ?? "" }, lang) : problem;

	return (
		<div className="shrink-0 space-y-2 border-t border-node-border px-5 pt-3 pb-4">
			<p role="status" className="sr-only">
				{announce}
			</p>
			{problem && (
				<p className="flex flex-wrap items-center gap-x-3 text-12 text-pen-auditor tabular-nums">
					<span aria-hidden>{problem}</span>
					{retry && (
						<button type="button" onClick={() => send(retry)} className="relative text-ink-1 underline underline-offset-4 after:absolute after:-inset-2 max-sm:after:-inset-y-3">
							{t("actions.retry", {}, lang)}
						</button>
					)}
				</p>
			)}
			<RadioGroup aria-label={t("ask.expert", {}, lang)} value={agent} onValueChange={(value) => setAgent(value as AskAgent)} className="grid grid-cols-3 rounded-xs border border-control-border">
				{STAGES.map((stage) => (
					<Radio.Root
						key={stage}
						value={stage}
						title={t(`ask.role.${stage}`, {}, lang)}
						className={`relative flex h-8 cursor-default items-center justify-center gap-2 text-14 text-ink-2 transition-[background-color] select-none not-first:border-l not-first:border-control-border hover:bg-paper focus-visible:outline-offset-[-2px] after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 data-[checked]:font-medium data-[checked]:text-ink-1 max-sm:h-11 ${PEN_BAR[stage]}`}
					>
						<CrewMark stage={stage} />
						{CREW[stage].name}
					</Radio.Root>
				))}
			</RadioGroup>
			<form
				onSubmit={(event) => {
					event.preventDefault();
					submit();
				}}
				className="flex items-end gap-2"
			>
				<textarea
					ref={inputRef}
					value={draft}
					onChange={(event) => setDraft(event.target.value)}
					onKeyDown={(event) => {
						if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
						event.preventDefault();
						submit();
					}}
					rows={1}
					maxLength={500}
					aria-label={t("ask.input", {}, lang)}
					placeholder={t(`ask.placeholder.${agent}`, {}, lang)}
					className="max-h-32 min-h-9 min-w-0 flex-1 resize-none rounded-xs border border-control-border bg-paper px-2 py-[7px] text-14 text-ink-1 [field-sizing:content] placeholder:text-ink-3 max-sm:min-h-11 max-sm:py-[11px]"
				/>
				{busy ? (
					<button type="button" onClick={ask.cancel} className="flex h-9 min-w-20 shrink-0 items-center justify-center gap-2 rounded-xs border border-control-border bg-sheet px-3 text-14 text-ink-1 transition-[background-color] hover:bg-paper max-sm:h-11">
						<Square aria-hidden className="size-3 fill-current" />
						{t("ask.stop", {}, lang)}
					</button>
				) : (
					<button
						type="submit"
						disabled={!draft.trim() || Boolean(wait)}
						className="flex h-9 min-w-20 shrink-0 items-center justify-center gap-2 rounded-xs bg-ink-1 px-3 text-14 text-paper tabular-nums transition-opacity disabled:opacity-40 max-sm:h-11"
					>
						{wait ? (
							t("actions.wait", { seconds: wait }, lang)
						) : (
							<>
								<ArrowUp aria-hidden className="size-4" />
								{t("ask.send", {}, lang)}
							</>
						)}
					</button>
				)}
			</form>
		</div>
	);
}
