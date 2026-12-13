import { useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

export type Theme = "light" | "dark";

// TechStack 6.5. index.html already wrote the first theme into <html data-theme> before any stylesheet loaded.
const STORAGE_KEY = "repocrew.theme";
const listeners = new Set<() => void>();

function stored(): Theme | null {
	try {
		const value = localStorage.getItem(STORAGE_KEY);
		return value === "light" || value === "dark" ? value : null;
	} catch {
		return null;
	}
}

export function getTheme(): Theme {
	return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

/** One source for `data-theme`, `color-scheme`, `theme-color` and React Flow's `forceColorMode` (6.4 rule 1). */
function apply(theme: Theme): void {
	const root = document.documentElement;
	root.dataset.theme = theme;
	root.style.colorScheme = theme;
	document.querySelector('meta[name="theme-color"]')?.setAttribute("content", getComputedStyle(root).getPropertyValue("--paper").trim());
	listeners.forEach((listener) => listener());
}

function switchTo(theme: Theme): void {
	if (theme === getTheme()) return;
	const root = document.documentElement;
	const commit = () => {
		root.setAttribute("data-theme-switching", "");
		flushSync(() => apply(theme));
		requestAnimationFrame(() => requestAnimationFrame(() => root.removeAttribute("data-theme-switching")));
	};
	if (document.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches) document.startViewTransition(commit);
	else commit();
}

/** Follows the system until the user picks a theme; after that the stored choice wins (v1 has no "follow system" reset). */
export function initTheme(): void {
	matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (event) => {
		if (!stored()) switchTo(event.matches ? "dark" : "light");
	});
}

export function setTheme(theme: Theme): void {
	try {
		localStorage.setItem(STORAGE_KEY, theme);
	} catch {
		// blocked storage: the switch still applies to this page
	}
	switchTo(theme);
}

function subscribe(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

export function useTheme(): Theme {
	return useSyncExternalStore(subscribe, getTheme);
}
