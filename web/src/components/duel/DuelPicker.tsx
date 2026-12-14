import { ArrowRight } from "lucide-react";
import { useRef, useState, type FormEvent, type RefObject } from "react";
import { DUEL_PRESETS } from "../../lib/duel";
import { t, type Lang } from "../../lib/i18n";
import { parseRepoInput } from "../../lib/repoInput";
import { duelHref, navigate } from "../../lib/route";

type Problem = "errors.invalid_input" | "duel.same" | null;

/** One repository field. Hint and error share a grid cell, so an error moves nothing below it. */
function Field({
	id,
	label,
	value,
	problem,
	inputRef,
	lang,
	onChange,
}: {
	id: string;
	label: string;
	value: string;
	problem: Problem;
	inputRef: RefObject<HTMLInputElement | null>;
	lang: Lang;
	onChange: (value: string) => void;
}) {
	return (
		<div className="min-w-0">
			<label htmlFor={id} className="drawing-label block">
				{label}
			</label>
			<input
				ref={inputRef}
				id={id}
				value={value}
				onChange={(event) => onChange(event.target.value)}
				placeholder={t("home.placeholder", {}, lang)}
				aria-invalid={problem !== null}
				aria-describedby={`${id}-message`}
				autoComplete="off"
				autoCapitalize="off"
				autoCorrect="off"
				spellCheck={false}
				className="mt-2 h-12 w-full rounded-xs border border-control-border bg-sheet px-3 font-mono text-20 text-ink-1 outline-none placeholder:text-ink-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring aria-[invalid=true]:border-pen-auditor"
			/>
			<p id={`${id}-message`} className={`mt-2 min-h-[44px] text-14 leading-[22px] ${problem ? "text-pen-auditor" : "text-ink-3"}`}>
				{problem ? t(problem, {}, lang) : t("home.hint", {}, lang)}
			</p>
		</div>
	);
}

/**
 * `/duel`: two repositories, or one of the preset comparisons (PRD V3-01). Both fields are checked here with the home
 * page's parser, and the same repository twice is refused, before anything is requested.
 */
export function DuelPicker({ lang }: { lang: Lang }) {
	const [a, setA] = useState("");
	const [b, setB] = useState("");
	const [problems, setProblems] = useState<{ a: Problem; b: Problem }>({ a: null, b: null });
	const inputA = useRef<HTMLInputElement>(null);
	const inputB = useRef<HTMLInputElement>(null);

	function submit(event: FormEvent) {
		event.preventDefault();
		const left = parseRepoInput(a);
		const right = parseRepoInput(b);
		if (!left.ok) {
			setProblems({ a: "errors.invalid_input", b: right.ok ? null : "errors.invalid_input" });
			return inputA.current?.focus();
		}
		if (!right.ok) {
			setProblems({ a: null, b: "errors.invalid_input" });
			return inputB.current?.focus();
		}
		if (left.owner === right.owner && left.repo === right.repo) {
			setProblems({ a: null, b: "duel.same" });
			return inputB.current?.focus();
		}
		navigate(duelHref({ a: { owner: left.owner, repo: left.repo }, b: { owner: right.owner, repo: right.repo } }, lang));
	}

	const sheet = (index: number) => `D-0${index + 1}`;

	return (
		<main className="paper-grid flex min-h-[calc(100dvh-48px)] flex-col">
			<div className="mx-auto w-full max-w-[1200px] px-4 pt-12 pb-12 sm:px-6 lg:px-0 lg:pt-24">
				<div className="max-w-[720px] sm:min-h-[104px]">
					<h1 className="text-28 font-semibold tracking-title text-ink-1 max-sm:text-20">{t("duel.title", {}, lang)}</h1>
					<p className="mt-3 text-16 text-ink-2">{t("duel.lede", {}, lang)}</p>
				</div>

				<form onSubmit={submit} noValidate className="mt-12 grid max-w-[960px] items-start gap-x-4 gap-y-4 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:gap-y-0">
					<Field
						id="duel-a"
						label={t("duel.a", {}, lang)}
						value={a}
						problem={problems.a}
						inputRef={inputA}
						lang={lang}
						onChange={(value) => {
							setA(value);
							setProblems((current) => ({ ...current, a: null }));
						}}
					/>
					<span aria-hidden className="mt-[38px] font-mono text-14 text-ink-3 max-sm:hidden">
						{t("duel.vs", {}, lang)}
					</span>
					<Field
						id="duel-b"
						label={t("duel.b", {}, lang)}
						value={b}
						problem={problems.b}
						inputRef={inputB}
						lang={lang}
						onChange={(value) => {
							setB(value);
							setProblems((current) => ({ ...current, b: null }));
						}}
					/>
					<button
						type="submit"
						className="mt-2 flex h-12 w-44 items-center justify-center gap-2 rounded-xs bg-ink-1 text-16 font-medium text-paper sm:col-span-3 max-sm:w-full"
					>
						{t("duel.submit", {}, lang)}
						<ArrowRight aria-hidden className="size-4" />
					</button>
				</form>

				<section aria-labelledby="duel-presets" className="mt-12">
					<h2 id="duel-presets" className="drawing-label">
						{t("duel.presets", {}, lang)}
					</h2>
					<ul className="mt-2 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
						{DUEL_PRESETS.map((preset, index) => {
							const href = duelHref(preset, lang);
							return (
								<li key={href}>
									<a
										href={href}
										onClick={(event) => {
											if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
											event.preventDefault();
											navigate(href);
										}}
										className="group flex h-full flex-col rounded-xs border border-control-border bg-sheet p-4 transition-[border-color,box-shadow] hover:border-ink-1 hover:shadow-[inset_0_0_0_1px_var(--ink-1)]"
									>
										<span className="flex items-center justify-between font-mono text-11 tracking-label text-ink-3">
											{sheet(index)}
											<ArrowRight aria-hidden className="size-4 transition-colors group-hover:text-ink-1" />
										</span>
										<span className="mt-4 grid grid-cols-[20px_1fr] items-baseline gap-x-2 gap-y-1 font-mono text-16 font-medium text-ink-1">
											<span className="text-12 text-ink-3">A</span>
											<span className="[overflow-wrap:anywhere]">
												{preset.a.owner}/{preset.a.repo}
											</span>
											<span className="text-12 text-ink-3">B</span>
											<span className="[overflow-wrap:anywhere]">
												{preset.b.owner}/{preset.b.repo}
											</span>
										</span>
									</a>
								</li>
							);
						})}
					</ul>
				</section>
			</div>
		</main>
	);
}
