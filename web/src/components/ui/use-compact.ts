import { useSyncExternalStore } from "react";

const COMPACT = "(max-width: 639px)";

/** Below 640px (Tailwind `max-sm`): drawers become bottom sheets and side-by-side layouts stack. */
export function useCompact(): boolean {
	return useSyncExternalStore(
		(listener) => {
			const query = matchMedia(COMPACT);
			query.addEventListener("change", listener);
			return () => query.removeEventListener("change", listener);
		},
		() => matchMedia(COMPACT).matches,
	);
}
