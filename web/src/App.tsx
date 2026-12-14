import { lazy, Suspense, useEffect, useState } from "react";
import { Home } from "./components/home/Home";
import { TopBar } from "./components/TopBar";
import { setLang, t, useLang, type Lang } from "./lib/i18n";
import { homeHref, navigate, tourHref, useRoute } from "./lib/route";
import { useRepoRun } from "./lib/run";

// The drawing (React Flow, dagre) loads only for /tour. The home page fetches it once idle, so a preset opens at once.
const loadTour = () => import("./components/canvas/TourView");
const TourView = lazy(loadTour);
// Repo Duel (PRD V3-01) loads only on /duel; it shares the drawing code with /tour.
const DuelView = lazy(() => import("./components/duel/DuelView"));

export default function App() {
	const lang = useLang();
	const route = useRoute();
	const tour = route.name === "tour" ? route : null;
	const run = useRepoRun(tour && { owner: tour.owner, repo: tour.repo }, lang, tour?.sha);
	// PRD V1-01: a /tree/<ref> link is accepted but analyzed on the default branch; the result page says so.
	const [treeRef, setTreeRef] = useState<string | null>(null);

	useEffect(() => {
		if (route.name !== "home") return;
		const timer = setTimeout(() => void loadTour(), 1000);
		return () => clearTimeout(timer);
	}, [route.name]);

	function switchLang(next: Lang) {
		if (!tour) return setLang(next);
		// PRD 7.2: keep the shown commit, and change `?lang=` and `?sha=` in one replaceState.
		setLang(next, { sha: run.analysis?.repo.commitSha ?? run.scout?.repo.commitSha ?? tour.sha });
	}

	return (
		<>
			<TopBar lang={lang} onLang={switchLang} duel={route.name === "duel"} />
			{tour ? (
				<Suspense
					fallback={
						// Same paper as the drawing, so loading the chunk never flashes another color.
						<main aria-busy="true" className="paper-grid h-[calc(100dvh-48px)]">
							<span className="sr-only">{t("drawing.loading", {}, lang)}</span>
						</main>
					}
				>
					<TourView key={`${tour.owner}/${tour.repo}`} owner={tour.owner} repo={tour.repo} run={run} lang={lang} treeRef={treeRef} />
				</Suspense>
			) : route.name === "duel" ? (
				<Suspense
					fallback={
						<main aria-busy="true" className="paper-grid min-h-[calc(100dvh-48px)]">
							<span className="sr-only">{t("drawing.loading", {}, lang)}</span>
						</main>
					}
				>
					{/* On a duel route a language switch keeps the path and only changes ?lang= (setLang's replaceState). */}
					<DuelView pair={route.pair} lang={lang} />
				</Suspense>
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
