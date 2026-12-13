// Unstyled consumer of the logic layer for the M9 smoke test. U1 replaces it with the real UI.
import { type FormEvent, useMemo, useState } from "react";
import { recoveryFor, actionKey } from "./lib/errors";
import { buildGraph } from "./lib/graph";
import { LANGS, formatSeconds, initLang, setLang, t, useLang, type Lang } from "./lib/i18n";
import { agentProfileUrl, fileUrl } from "./lib/links";
import { parseRepoInput } from "./lib/repoInput";
import { homeHref, navigate, tourHref, useRoute } from "./lib/route";
import { STAGES, useRepoRun } from "./lib/run";
import { canGoBack, canGoForward, currentStep, useTour } from "./lib/tour";

const PRESETS = ["fetchai/uAgents", "pallets/flask", "honojs/hono", "umami-software/umami"];
const TOUR_READY = new Set(["cached", "stale", "done", "partial"]);

export default function App() {
	useState(() => initLang());
	const lang = useLang();
	const route = useRoute();
	const viewLang = lang;

	// One replaceState for `?lang=` and `?sha=`: switching language on a page adds no history entry (PRD 7.2).
	function switchLang(next: Lang, sha: string | null) {
		setLang(next, route.name === "tour" ? { sha } : {});
	}

	return (
		<main>
			<nav>
				<a href={homeHref(viewLang)} onClick={(event) => (event.preventDefault(), navigate(homeHref(viewLang)))}>
					RepoCrew
				</a>{" "}
				{/* On a result page only the page knows the shown commit, so the language buttons live there. */}
				{route.name !== "tour" &&
					LANGS.map((code) => (
						<button key={code} type="button" data-testid={`lang-${code}`} disabled={code === viewLang} onClick={() => switchLang(code, null)}>
							{t(`languages.${code}`, {}, viewLang)}
						</button>
					))}
			</nav>
			{route.name === "tour" ? (
				<TourPage key={`${route.owner}/${route.repo}`} owner={route.owner} repo={route.repo} lang={viewLang} sha={route.sha} onSwitchLang={switchLang} />
			) : (
				<Home lang={viewLang} />
			)}
		</main>
	);
}

function Home({ lang }: { lang: Lang }) {
	const [text, setText] = useState("");
	const [invalid, setInvalid] = useState(false);
	function submit(event: FormEvent) {
		event.preventDefault();
		const parsed = parseRepoInput(text);
		setInvalid(!parsed.ok);
		if (parsed.ok) navigate(tourHref(parsed.owner, parsed.repo, { lang }));
	}
	return (
		<section>
			<form onSubmit={submit}>
				<input data-testid="repo-input" value={text} onChange={(event) => setText(event.target.value)} />
				<button type="submit">Analyze</button>
				{invalid && <p data-testid="input-error">{t("errors.invalid_input", {}, lang)}</p>}
			</form>
			<ul>
				{PRESETS.map((preset) => (
					<li key={preset}>
						<a href={tourHref(...(preset.toLowerCase().split("/") as [string, string]), { lang })} onClick={(event) => (event.preventDefault(), navigate(event.currentTarget.getAttribute("href")!))}>
							{preset}
						</a>
					</li>
				))}
			</ul>
		</section>
	);
}

function TourPage({ owner, repo, lang, sha, onSwitchLang }: { owner: string; repo: string; lang: Lang; sha: string | null; onSwitchLang: (lang: Lang, sha: string | null) => void }) {
	const run = useRepoRun({ owner, repo }, lang, sha);
	const graph = useMemo(() => (run.map ? buildGraph({ map: run.map, audit: run.audit, excerpts: run.analysis?.excerpts }) : null), [run.map, run.audit, run.analysis]);
	const { state: tour, controller } = useTour();
	const [selected, setSelected] = useState<string | null>(null);
	const [restored, setRestored] = useState<string>("");
	const step = currentStep(run.map, tour);
	const around = selected && graph ? graph.neighborhood(selected) : null;
	const node = selected ? run.map?.nodes.find((candidate) => candidate.id === selected) : null;
	const commit = run.analysis?.repo.commitSha ?? sha;

	return (
		<section>
			<h1>
				{owner}/{repo}
				{commit ? `@${commit.slice(0, 7)}` : ""}
			</h1>
			<p data-testid="status">
				phase=<b data-testid="phase">{run.phase}</b> live=<b data-testid="live">{String(run.isLive)}</b> stale={String(run.stale)} lang={lang} runId={run.runId ?? "-"} analysis={run.analysis?.runId ?? "-"}
			</p>
			{run.error && (
				<p data-testid="error">
					{run.error}: {t(recoveryFor(run.error).message, { seconds: run.retryAfterSec ?? 0 }, lang)} [{recoveryFor(run.error).actions.map((action) => t(actionKey(action), { seconds: run.retryAfterSec ?? 0 }, lang)).join(" | ")}]
				</p>
			)}
			<p>
				<button type="button" data-testid="rerun" onClick={run.rerun}>
					Rerun live
				</button>{" "}
				<button type="button" data-testid="retry-auditor" disabled={run.analysis?.status !== "partial"} onClick={run.retryAuditor}>
					Retry Auditor
				</button>{" "}
				{LANGS.filter((code) => code !== lang).map((code) => (
					<button key={code} type="button" data-testid={`switch-${code}`} onClick={() => onSwitchLang(code, commit)}>
						{t(`languages.${code}`, {}, lang)} @ sha
					</button>
				))}
			</p>
			<ol data-testid="stages">
				{STAGES.map((name) => {
					const stage = run.stages[name];
					return (
						<li key={name} data-testid={`stage-${name}`}>
							{name}: <b>{stage.status}</b> {stage.durationMs !== null ? formatSeconds(stage.durationMs, lang) : ""} {stage.model ?? ""}{" "}
							<a href={agentProfileUrl(stage.agentAddress)} target="_blank" rel="noreferrer">
								{stage.agentAddress.slice(0, 12)}…
							</a>
						</li>
					);
				})}
			</ol>
			<ol data-testid="notes">
				{run.notes.map((note) => (
					<li key={note.seq}>
						[{note.elapsedMs} ms] {note.stage}: {note.line}
					</li>
				))}
			</ol>
			{run.map && graph && (
				<div>
					<p data-testid="headline">{run.map.headline}</p>
					<p>
						<button type="button" data-testid="tour-enter" disabled={!TOUR_READY.has(run.phase) || tour.active} onClick={() => controller.enter({ x: 10, y: 20, zoom: 0.9 })}>
							Start tour
						</button>{" "}
						<button type="button" data-testid="tour-prev" disabled={!canGoBack(tour)} onClick={controller.prev}>
							Previous
						</button>{" "}
						<button type="button" data-testid="tour-next" disabled={!canGoForward(tour)} onClick={controller.next}>
							Next
						</button>{" "}
						<button type="button" data-testid="tour-play" disabled={!tour.active} onClick={controller.toggle}>
							{tour.playing ? "Pause" : "Autoplay"}
						</button>{" "}
						<button
							type="button"
							data-testid="tour-exit"
							disabled={!tour.active}
							onClick={() => {
								const viewport = controller.exit();
								setRestored(viewport ? `restored viewport x=${viewport.x} y=${viewport.y} zoom=${viewport.zoom}` : "");
							}}
						>
							Exit
						</button>{" "}
						<span data-testid="tour-state">{tour.active ? `${tour.step} / 5${tour.playing ? " (playing)" : ""}` : restored || "tour off"}</span>
					</p>
					{step && (
						<p data-testid="tour-step">
							<b>{step.title}</b> {step.narration} focus={step.focusNodeIds.join(",")}
						</p>
					)}
					<ul data-testid="nodes">
						{graph.nodes.map((flowNode) => (
							<li key={flowNode.id} data-testid={`node-${flowNode.id}`}>
								<button
									type="button"
									onClick={() => {
										controller.nodeClick();
										setSelected(flowNode.id);
									}}
								>
									{flowNode.data.node.label}
								</button>{" "}
								({flowNode.data.node.kind}) at {flowNode.position.x.toFixed(0)},{flowNode.position.y.toFixed(0)}
								{flowNode.data.badges ? ` +${flowNode.data.badges.highlights} -${flowNode.data.badges.risks}` : ""}
								{around?.nodeIds.has(flowNode.id) ? " *" : ""}
							</li>
						))}
					</ul>
					{node && run.analysis && (
						<div data-testid="drawer">
							<p>{node.summary}</p>
							<ul>
								{node.files.map((file) => (
									<li key={file.path}>
										<a href={fileUrl(run.analysis!.repo, file)} target="_blank" rel="noreferrer">
											{file.path}
										</a>{" "}
										{graph.excerptFor(file.path) ? `excerpt, cited lines ${graph.citedLines(file.path).length}` : "source not read"}
									</li>
								))}
							</ul>
						</div>
					)}
					{run.audit && (
						<ul data-testid="findings">
							{run.audit.findings.map((finding) => (
								<li key={finding.id}>
									{finding.type}: {finding.title}
								</li>
							))}
						</ul>
					)}
				</div>
			)}
		</section>
	);
}
