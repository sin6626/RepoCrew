import { Select } from "@base-ui/react/select";
import { Check, ChevronDown, Languages, Moon, Sun } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { LANGS, t, type Lang } from "../lib/i18n";
import { duelHref, homeHref, navigate } from "../lib/route";
import { setTheme, useTheme } from "../theme/theme";
import { Tooltip } from "./ui/tooltip";

const PRESS = { type: "spring", visualDuration: 0.16, bounce: 0 } as const;

/**
 * Both switchers sit flush right at fixed widths (112px + 32px), so no language or theme can move them. The site's
 * sections (Repo Duel) sit left, after the home link; the current one is underlined like a drawing tab.
 */
export function TopBar({ lang, onLang, duel }: { lang: Lang; onLang: (next: Lang) => void; duel: boolean }) {
	return (
		// The hairline is an inset shadow, not a border, so the 48px bar centers 32px controls on whole pixels.
		<header className="sticky top-0 z-20 flex h-12 items-center justify-between bg-paper px-4 shadow-[inset_0_-1px_0_var(--hairline)] sm:px-6">
			<nav aria-label={t("topbar.sections", {}, lang)} className="flex h-full items-center gap-6 max-sm:gap-4">
				<a
					href={homeHref(lang)}
					aria-label={t("topbar.home", {}, lang)}
					onClick={(event) => {
						event.preventDefault();
						navigate(homeHref(lang));
					}}
					className="relative font-mono text-14 font-medium text-ink-1 after:absolute after:-inset-y-3 after:-inset-x-2"
				>
					RepoCrew
				</a>
				<a
					href={duelHref(null, lang)}
					aria-current={duel ? "page" : undefined}
					onClick={(event) => {
						if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
						event.preventDefault();
						navigate(duelHref(null, lang));
					}}
					className="flex h-full items-center px-1 text-14 whitespace-nowrap text-ink-2 transition-[color] hover:text-ink-1 aria-[current=page]:text-ink-1 aria-[current=page]:shadow-[inset_0_-2px_0_var(--ink-1)]"
				>
					{t("nav.duel", {}, lang)}
				</a>
			</nav>
			<div className="flex items-center gap-3">
				<LanguageSwitcher lang={lang} onLang={onLang} />
				<ThemeToggle lang={lang} />
			</div>
		</header>
	);
}

function LanguageSwitcher({ lang, onLang }: { lang: Lang; onLang: (next: Lang) => void }) {
	// Each language is listed under its own name and its own `lang`, so the Japanese name keeps Japanese glyphs on a Chinese page.
	const items = LANGS.map((code) => ({ value: code, label: t(`languages.${code}`, {}, code) }));
	return (
		<Select.Root items={items} value={lang} onValueChange={(next) => next && next !== lang && onLang(next)}>
			<Select.Trigger
				aria-label={t("topbar.language", {}, lang)}
				className="relative flex h-8 w-28 items-center gap-1 rounded-xs border border-control-border bg-sheet px-2 text-14 text-ink-1 transition-[background-color] hover:bg-paper after:absolute after:inset-x-0 after:-inset-y-1.5 data-[popup-open]:bg-paper"
			>
				<Languages aria-hidden className="size-4 shrink-0 text-ink-3" />
				<Select.Value className="min-w-0 flex-1 truncate text-left" />
				<Select.Icon className="flex shrink-0 text-ink-3">
					<ChevronDown aria-hidden className="size-3" />
				</Select.Icon>
			</Select.Trigger>
			<Select.Portal>
				{/* Above the drawers (z-40), which are not modal and can stay open while the language changes. */}
				<Select.Positioner side="bottom" align="end" sideOffset={4} alignItemWithTrigger={false} className="z-50">
					<Select.Popup className="w-(--anchor-width) rounded-xs border border-control-border bg-sheet py-1 transition-opacity duration-100 outline-none data-[ending-style]:opacity-0 data-[starting-style]:opacity-0">
						<Select.List>
							{items.map((item) => (
								<Select.Item
									key={item.value}
									value={item.value}
									lang={item.value}
									className="flex h-8 cursor-default items-center gap-2 px-2 text-14 text-ink-1 outline-none select-none data-[highlighted]:bg-paper max-sm:h-11"
								>
									<span className="flex size-4 shrink-0 items-center justify-center">
										<Select.ItemIndicator>
											<Check aria-hidden className="size-3.5" />
										</Select.ItemIndicator>
									</span>
									<Select.ItemText>{item.label}</Select.ItemText>
								</Select.Item>
							))}
						</Select.List>
					</Select.Popup>
				</Select.Positioner>
			</Select.Portal>
		</Select.Root>
	);
}

function ThemeToggle({ lang }: { lang: Lang }) {
	const theme = useTheme();
	const next = theme === "dark" ? "light" : "dark";
	const label = t(next === "dark" ? "theme.toDark" : "theme.toLight", {}, lang);
	// With reduced motion the icon simply swaps; MotionConfig alone would still fade it.
	const fade = !useReducedMotion();
	const icon = theme === "dark" ? <Sun aria-hidden className="size-4" /> : <Moon aria-hidden className="size-4" />;
	// `after:-inset-1.5` widens the 32px button to a 44x44 touch target (6.5) without moving anything.
	return (
		<Tooltip label={label}>
			<motion.button
				type="button"
				aria-label={label}
				onClick={() => setTheme(next)}
				whileTap={{ scale: 0.94 }}
				transition={PRESS}
				className="relative grid size-8 shrink-0 place-items-center rounded-xs border border-control-border bg-sheet text-ink-1 transition-[background-color] hover:bg-paper after:absolute after:-inset-1.5"
			>
				{fade ? (
					<AnimatePresence mode="popLayout" initial={false}>
						<motion.span key={theme} initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.8 }} transition={PRESS} className="flex">
							{icon}
						</motion.span>
					</AnimatePresence>
				) : (
					<span className="flex">{icon}</span>
				)}
			</motion.button>
		</Tooltip>
	);
}
