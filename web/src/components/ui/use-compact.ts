import { useSyncExternalStore } from "react";

function useMedia(query: string): boolean {
	return useSyncExternalStore(
		(listener) => {
			const media = matchMedia(query);
			media.addEventListener("change", listener);
			return () => media.removeEventListener("change", listener);
		},
		() => matchMedia(query).matches,
		() => false,
	);
}

/** Below 640px (Tailwind `max-sm`): drawers become bottom sheets and side-by-side layouts stack. */
export function useCompact(): boolean {
	return useMedia("(max-width: 639px)");
}

/** Below 768px (Tailwind `max-md`): phones and small tablets get the Map | List switch and the bottom zoom strip. */
export function useNarrow(): boolean {
	return useMedia("(max-width: 767px)");
}

/** From 1024px (Tailwind `lg`): the map bottom edge has room for zoom controls, Quick Peek and the title block side by side. */
export function useWide(): boolean {
	return useMedia("(min-width: 1024px)");
}
