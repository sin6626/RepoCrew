import { Background, BackgroundVariant, Position, ReactFlow, type Edge, type Node } from "@xyflow/react";
import { useMemo, useState } from "react";
import { Home } from "./components/home/Home";
import { TopBar } from "./components/TopBar";
import { recoveryFor } from "./lib/errors";
import { buildGraph, NODE_HEIGHT, NODE_WIDTH } from "./lib/graph";
import { setLang, t, useLang, type Lang } from "./lib/i18n";
import { homeHref, navigate, tourHref, useRoute } from "./lib/route";
import { useRepoRun, type RepoRun } from "./lib/run";
import { useTheme } from "./theme/theme";

export default function App() {
	const lang = useLang();
	const route = useRoute();
	const tour = route.name === "tour" ? route : null;
	const run = useRepoRun(tour && { owner: tour.owner, repo: tour.repo }, lang, tour?.sha);
	// PRD V1-01: a /tree/<ref> link is accepted but analyzed on the default branch; the result page says so.
	const [treeRef, setTreeRef] = useState<string | null>(null);

	function switchLang(next: Lang) {
		if (!tour) return setLang(next);
		// PRD 7.2: keep the shown commit, and change `?lang=` and `?sha=` in one replaceState.
		setLang(next, { sha: run.analysis?.repo.commitSha ?? run.scout?.repo.commitSha ?? tour.sha });
	}

	return (
		<>
			<TopBar lang={lang} onLang={switchLang} />
			{tour ? (
				<TourShell owner={tour.owner} repo={tour.repo} run={run} lang={lang} treeRef={treeRef} />
			) : route.name === "home" ? (
				<Home
					lang={lang}
					onOpen={(target) => {
						setTreeRef(target.ref);
						navigate(tourHref(target.owner, target.repo, { lang }));
					}}
				/>
			) : (
				<NotFound lang={lang} />
			)}
		</>
	);
}

// U1 shell for /tour: the drawing's header and a plain canvas. U2 replaces it with the drafting-table canvas.
function TourShell({ owner, repo, run, lang, treeRef }: { owner: string; repo: string; run: RepoRun; lang: Lang; treeRef: string | null }) {
	const theme = useTheme();
	const graph = useMemo(() => (run.map ? buildGraph({ map: run.map, audit: run.audit, excerpts: run.analysis?.excerpts }) : null), [run.map, run.audit, run.analysis]);
	const nodes = useMemo<Node[]>(
		() =>
			graph?.nodes.map((node) => ({
				id: node.id,
				position: node.position,
				data: { label: node.data.node.label },
				width: NODE_WIDTH,
				height: NODE_HEIGHT,
				// dagre lays the map out left to right.
				sourcePosition: Position.Right,
				targetPosition: Position.Left,
			})) ?? [],
		[graph],
	);
	const edges = useMemo<Edge[]>(() => graph?.edges.map((edge) => ({ id: edge.id, source: edge.source, target: edge.target })) ?? [], [graph]);
	const sha = run.analysis?.repo.commitSha ?? run.scout?.repo.commitSha ?? null;

	return (
		<main className="flex h-[calc(100dvh-48px)] flex-col">
			<div className="flex min-h-10 flex-wrap items-center gap-x-4 gap-y-1 border-b border-hairline px-4 py-2 sm:px-6">
				<span className="font-mono text-14 text-ink-1 [overflow-wrap:anywhere]">
					{owner}/{repo}
					{sha && <span className="text-ink-3 tabular-nums">@{sha.slice(0, 7)}</span>}
				</span>
				<span className="drawing-label">{t(`tour.phase.${run.phase}`, {}, lang)}</span>
				{treeRef && <span className="text-12 text-ink-2">{t("tour.treeRef", {}, lang)}</span>}
				{run.error && <span className="text-12 text-pen-auditor">{t(recoveryFor(run.error).message, { seconds: run.retryAfterSec ?? 0 }, lang)}</span>}
			</div>
			<div className="min-h-0 flex-1">
				<ReactFlow nodes={nodes} edges={edges} forceColorMode={theme} fitView minZoom={0.25} maxZoom={2} nodesDraggable={false} nodesConnectable={false}>
					<Background id="grid-minor" className="rc-grid-minor" variant={BackgroundVariant.Lines} gap={24} />
					<Background id="grid-major" className="rc-grid-major" variant={BackgroundVariant.Lines} gap={120} />
				</ReactFlow>
			</div>
		</main>
	);
}

function NotFound({ lang }: { lang: Lang }) {
	return (
		<main className="paper-grid min-h-[calc(100dvh-48px)] px-4 pt-24 sm:px-6">
			<h1 className="text-20 font-semibold text-ink-1">{t("notFound.title", {}, lang)}</h1>
			<a
				href={homeHref(lang)}
				onClick={(event) => {
					event.preventDefault();
					navigate(homeHref(lang));
				}}
				className="mt-4 inline-block text-14 text-pen-scout underline underline-offset-4"
			>
				{t("notFound.back", {}, lang)}
			</a>
		</main>
	);
}
