import { useSyncExternalStore } from "react";

const REDUCE = "(prefers-reduced-motion: reduce)";

/**
 * `prefers-reduced-motion: reduce`, read at once and followed while the page is open. motion's own hook reads it only
 * once, so a switch mid-run left the live motion mounted (hidden by CSS); this one re-renders and it unmounts.
 */
export function usePrefersReducedMotion(): boolean {
	return useSyncExternalStore(
		(listener) => {
			const query = matchMedia(REDUCE);
			query.addEventListener("change", listener);
			return () => query.removeEventListener("change", listener);
		},
		() => matchMedia(REDUCE).matches,
		() => false,
	);
}
