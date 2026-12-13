import { useEffect, useState } from "react";

/** Seconds left of a `retryAfterSec`, counted down once per second from when the value arrived. `null` when there is none. */
export function useCountdown(seconds: number | null): number | null {
	const [left, setLeft] = useState(seconds);
	useEffect(() => {
		setLeft(seconds);
		if (!seconds) return;
		const until = Date.now() + seconds * 1000;
		const timer = setInterval(() => {
			const next = Math.max(0, Math.ceil((until - Date.now()) / 1000));
			setLeft(next);
			if (next === 0) clearInterval(timer);
		}, 1000);
		return () => clearInterval(timer);
	}, [seconds]);
	return left;
}
