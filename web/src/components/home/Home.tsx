import { ArrowRight, ArrowUpRight, Circle, Square, Triangle, type LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import { useRef, useState, type FormEvent } from "react";
import { AGENT_ADDRESSES } from "../../lib/agents";
import { t, type DictKey, type Lang } from "../../lib/i18n";
import { agentProfileUrl } from "../../lib/links";
import { parseRepoInput, type RepoTarget } from "../../lib/repoInput";
import { tourHref } from "../../lib/route";

// PRD V1-01: this order, fetchai/uAgents first. Drawing numbers A-01 to A-04 (TechStack 6.6).
const PRESETS: readonly { sheet: string; owner: string; repo: string; note: DictKey }[] = [
	{ sheet: "A-01", owner: "fetchai", repo: "uAgents", note: "home.preset.uagents" },
	{ sheet: "A-02", owner: "pallets", repo: "flask", note: "home.preset.flask" },
	{ sheet: "A-03", owner: "honojs", repo: "hono", note: "home.preset.hono" },
	{ sheet: "A-04", owner: "umami-software", repo: "umami", note: "home.preset.umami" },
];

// The three pens: shape and color together, so the crew reads the same without color (6.6).
const CREW: readonly { stage: "scout" | "architect" | "auditor"; name: string; Mark: LucideIcon; pen: string }[] = [
	{ stage: "scout", name: "Scout", Mark: Triangle, pen: "text-pen-scout" },
	{ stage: "architect", name: "Architect", Mark: Square, pen: "text-pen-architect" },
	{ stage: "auditor", name: "Auditor", Mark: Circle, pen: "text-pen-auditor" },
];

const PRESS = { type: "spring", visualDuration: 0.16, bounce: 0 } as const;

/** `onOpen` gets every way out of this page: a typed repository (with its `/tree/<ref>`, if any) or a preset. */
export function Home({ lang, onOpen }: { lang: Lang; onOpen: (target: RepoTarget & { ref: string | null }) => void }) {
	const [text, setText] = useState("");
	const [invalid, setInvalid] = useState(false);
	const input = useRef<HTMLInputElement>(null);

	function submit(event: FormEvent) {
		event.preventDefault();
		const parsed = parseRepoInput(text);
		if (!parsed.ok) {
			setInvalid(true);
			input.current?.focus();
			return;
		}
		onOpen(parsed);
	}

	return (
		<main className="paper-grid flex min-h-[calc(100dvh-48px)] flex-col">
			{/* At 1440 the 1200px column starts on the 120px major grid line. */}
			<div className="mx-auto flex w-full max-w-[1200px] flex-1 flex-col px-4 pt-12 pb-6 sm:px-6 xl:px-0 lg:pt-24">
				{/* Reserves the tallest language's height (two CJK lines), so switching language never moves the form or the presets. */}
				<div className="max-w-[720px] sm:min-h-[104px]">
					<h1 className="text-28 font-semibold tracking-title text-ink-1 max-sm:text-20">{t("home.title", {}, lang)}</h1>
					<p className="mt-3 text-16 text-ink-2">{t("home.lede", {}, lang)}</p>
				</div>

				<form onSubmit={submit} noValidate className="mt-12 max-w-[840px]">
					<label htmlFor="repo" className="drawing-label block">
						{t("home.field", {}, lang)}
					</label>
					<div className="mt-2 flex h-16 rounded-xs border border-control-border bg-sheet has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-focus-ring has-[input[aria-invalid=true]]:border-pen-auditor max-sm:h-auto max-sm:flex-col">
						<input
							ref={input}
							id="repo"
							value={text}
							onChange={(event) => {
								setText(event.target.value);
								setInvalid(false);
							}}
							placeholder={t("home.placeholder", {}, lang)}
							aria-invalid={invalid}
							aria-describedby={invalid ? "repo-error" : "repo-hint"}
							autoComplete="off"
							autoCapitalize="off"
							autoCorrect="off"
							spellCheck={false}
							className="h-16 min-w-0 flex-1 bg-transparent max-sm:flex-none px-4 font-mono text-28 text-ink-1 outline-none placeholder:text-ink-3 max-sm:h-14 max-sm:text-20"
						/>
						<motion.button
							type="submit"
							whileTap={{ scale: 0.97 }}
							transition={PRESS}
							className="flex w-44 shrink-0 items-center justify-center gap-2 bg-ink-1 text-16 font-medium text-paper max-sm:h-12 max-sm:w-full"
						>
							{t("home.submit", {}, lang)}
							<ArrowRight aria-hidden className="size-4" />
						</motion.button>
					</div>
					{/* Hint and error share one grid cell: the taller one sets the height, so showing the error moves nothing below. */}
					<div className="mt-2 grid text-14 leading-[22px]">
						<p id="repo-hint" className={`col-start-1 row-start-1 text-ink-3 ${invalid ? "invisible" : ""}`}>
							{t("home.hint", {}, lang)}
						</p>
						<p id="repo-error" className={`col-start-1 row-start-1 text-pen-auditor ${invalid ? "" : "invisible"}`}>
							{t("errors.invalid_input", {}, lang)}
						</p>
					</div>
				</form>

				<section aria-labelledby="presets" className="mt-12 mb-12">
					<h2 id="presets" className="drawing-label">
						{t("home.presets", {}, lang)}
					</h2>
					<ul className="mt-2 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
						{PRESETS.map((preset) => {
							const href = tourHref(preset.owner.toLowerCase(), preset.repo.toLowerCase(), { lang });
							return (
								<li key={preset.sheet}>
									<a
										href={href}
										onClick={(event) => {
											event.preventDefault();
											onOpen({ owner: preset.owner.toLowerCase(), repo: preset.repo.toLowerCase(), ref: null });
										}}
										className="group flex h-full flex-col rounded-xs border border-control-border sm:h-34 bg-sheet p-4 transition-[border-color,box-shadow] hover:border-ink-1 hover:shadow-[inset_0_0_0_1px_var(--ink-1)]"
									>
										<span className="flex items-center justify-between font-mono text-11 tracking-label text-ink-3">
											{preset.sheet}
											<ArrowRight aria-hidden className="size-4 transition-colors group-hover:text-ink-1" />
										</span>
										<span className="mt-4 font-mono text-16 font-medium text-ink-1 [overflow-wrap:anywhere]">
											{preset.owner}/{preset.repo}
										</span>
										<span className="mt-1 line-clamp-2 text-12 text-ink-3">{t(preset.note, {}, lang)}</span>
									</a>
								</li>
							);
						})}
					</ul>
				</section>

				<CrewBlock lang={lang} />
			</div>
		</main>
	);
}

function shortAddress(address: string): string {
	return `${address.slice(0, 7)}…${address.slice(-3)}`;
}

function ProfileLink({ name, address, lang }: { name: string; address: string; lang: Lang }) {
	return (
		<a
			href={agentProfileUrl(address)}
			target="_blank"
			rel="noreferrer"
			aria-label={t("home.crew.profile", { name }, lang)}
			className="flex items-center gap-1 font-mono text-12 leading-4 text-ink-2 tabular-nums hover:text-ink-1 min-h-6 max-sm:min-h-11"
		>
			{shortAddress(address)}
			<ArrowUpRight aria-hidden className="size-3" />
		</a>
	);
}

/** The sheet's title block: who surveyed, drew and checked it, each a real uAgent on Fetch.ai (J1, V1-02). */
function CrewBlock({ lang }: { lang: Lang }) {
	return (
		<section aria-label={t("home.crew.title", {}, lang)} className="mt-auto w-full max-w-[380px] self-end rounded-xs border border-node-border bg-sheet">
			{CREW.map(({ stage, name, Mark, pen }) => (
				<div key={stage} className="grid h-9 grid-cols-[88px_1fr_auto] items-center border-b border-node-border max-sm:h-11">
					<span className="drawing-label flex h-full items-center border-r border-node-border px-2">{t(`home.crew.${stage}`, {}, lang)}</span>
					<span className="flex items-center gap-2 px-2 text-14 text-ink-1">
						<Mark aria-hidden className={`size-2.5 fill-current ${pen}`} strokeWidth={0} />
						{name}
					</span>
					<span className="px-2">
						<ProfileLink name={name} address={AGENT_ADDRESSES[stage]} lang={lang} />
					</span>
				</div>
			))}
			<div className="flex h-9 items-center justify-between px-2 max-sm:h-11">
				<span className="font-mono text-12 text-ink-3">Coordinator · Fetch.ai</span>
				<ProfileLink name="Coordinator" address={AGENT_ADDRESSES.coordinator} lang={lang} />
			</div>
		</section>
	);
}
