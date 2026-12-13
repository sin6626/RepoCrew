import { useLayoutEffect, useRef, useState, type CSSProperties, type UIEvent } from "react";

const FADE = 24;

/**
 * For a fixed-height scroll box: fades its top or bottom edge only while lines are really hidden there, measured from
 * the scroll box after every render and on scroll. A line at the edge is never cut without the fade saying "more".
 */
export function useEdgeFade<T extends HTMLElement>() {
	const ref = useRef<T>(null);
	const [hidden, setHidden] = useState({ above: false, below: false });
	const measure = () => {
		const element = ref.current;
		if (!element) return;
		const next = { above: element.scrollTop > 0, below: element.scrollTop + element.clientHeight < element.scrollHeight - 1 };
		setHidden((previous) => (previous.above === next.above && previous.below === next.below ? previous : next));
	};
	useLayoutEffect(measure);
	const style: CSSProperties | undefined =
		hidden.above || hidden.below
			? { maskImage: `linear-gradient(to bottom, ${hidden.above ? `transparent, black ${FADE}px` : "black"}, ${hidden.below ? `black calc(100% - ${FADE}px), transparent` : "black"})` }
			: undefined;
	return { ref, style, onScroll: (_event: UIEvent<T>) => measure() };
}
