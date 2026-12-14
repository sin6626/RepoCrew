import { useCallback, useEffect, useState } from "react";

export type CopyStatus = "idle" | "copied" | "failed";

/** Copies text to the clipboard. "copied" falls back to "idle" after 1.5s; "failed" stays, so a fallback can show. */
export function useCopy(): [CopyStatus, (text: string) => void] {
	const [status, setStatus] = useState<CopyStatus>("idle");
	useEffect(() => {
		if (status !== "copied") return;
		const timer = setTimeout(() => setStatus("idle"), 1500);
		return () => clearTimeout(timer);
	}, [status]);
	const copy = useCallback((text: string) => {
		// No clipboard API outside a secure context, and some browsers refuse without a fresh user gesture.
		if (!navigator.clipboard) return setStatus("failed");
		navigator.clipboard.writeText(text).then(
			() => setStatus("copied"),
			() => setStatus("failed"),
		);
	}, []);
	return [status, copy];
}
