import { useEffect, useState, useSyncExternalStore } from "react";
import type { Viewport } from "@xyflow/react";
import type { ArchitectureMap, TourStep } from "./contract.gen";

export const TOUR_LENGTH = 5;
export const AUTOPLAY_INTERVAL_MS = 5000;

export interface TourState {
	active: boolean;
	/** 1..5 */
	step: number;
	playing: boolean;
	/** Where the camera was before the tour; handed back on exit (V1-05). */
	savedViewport: Viewport | null;
}

export type TourAction =
	| { type: "enter"; viewport: Viewport }
	| { type: "exit" }
	| { type: "next" }
	| { type: "prev" }
	| { type: "goto"; step: number }
	| { type: "play" }
	| { type: "pause" }
	| { type: "toggle" }
	| { type: "tick" }
	| { type: "nodeClick" };

export const IDLE_TOUR: TourState = { active: false, step: 1, playing: false, savedViewport: null };

const clamp = (step: number) => Math.min(TOUR_LENGTH, Math.max(1, Math.round(step)));

/** Pure V1-05 state machine. Autoplay stops on step 5; clicking any node pauses it. */
export function tourReducer(state: TourState, action: TourAction): TourState {
	if (action.type === "enter") return { active: true, step: 1, playing: false, savedViewport: action.viewport };
	if (!state.active) return state;
	switch (action.type) {
		case "exit":
			return IDLE_TOUR;
		case "next":
		case "tick": {
			const step = clamp(state.step + 1);
			return { ...state, step, playing: state.playing && step < TOUR_LENGTH };
		}
		case "prev":
			return { ...state, step: clamp(state.step - 1) };
		case "goto": {
			const step = clamp(action.step);
			return { ...state, step, playing: state.playing && step < TOUR_LENGTH };
		}
		case "play":
			return { ...state, playing: state.step < TOUR_LENGTH };
		case "pause":
		case "nodeClick":
			return { ...state, playing: false };
		case "toggle":
			return { ...state, playing: !state.playing && state.step < TOUR_LENGTH };
	}
}

export const canGoBack = (state: TourState): boolean => state.active && state.step > 1;
export const canGoForward = (state: TourState): boolean => state.active && state.step < TOUR_LENGTH;

export function currentStep(map: ArchitectureMap | null, state: TourState): TourStep | null {
	if (!map || !state.active) return null;
	return map.tour.find((step) => step.index === state.step) ?? null;
}

export interface TourTimers {
	setInterval: (callback: () => void, ms: number) => unknown;
	clearInterval: (handle: unknown) => void;
}

const browserTimers: TourTimers = {
	setInterval: (callback, ms) => setInterval(callback, ms),
	clearInterval: (handle) => clearInterval(handle as number),
};

/** The reducer plus the 5-second autoplay clock. Every manual step restarts the clock so a step always gets its full 5 s. */
export class TourController {
	private state: TourState = IDLE_TOUR;
	private readonly listeners = new Set<() => void>();
	private timer: unknown = null;

	constructor(private readonly timers: TourTimers = browserTimers) {}

	subscribe = (listener: () => void): (() => void) => {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	};

	getSnapshot = (): TourState => this.state;

	enter = (viewport: Viewport): void => this.dispatch({ type: "enter", viewport });
	next = (): void => this.dispatch({ type: "next" });
	prev = (): void => this.dispatch({ type: "prev" });
	goto = (step: number): void => this.dispatch({ type: "goto", step });
	play = (): void => this.dispatch({ type: "play" });
	pause = (): void => this.dispatch({ type: "pause" });
	toggle = (): void => this.dispatch({ type: "toggle" });
	nodeClick = (): void => this.dispatch({ type: "nodeClick" });

	/** Leaves the tour and returns the viewport saved on entry, for the UI to fly back to. */
	exit = (): Viewport | null => {
		const viewport = this.state.savedViewport;
		this.dispatch({ type: "exit" });
		return viewport;
	};

	dispose = (): void => this.stopClock();

	private dispatch(action: TourAction): void {
		const previous = this.state;
		this.state = tourReducer(previous, action);
		if (this.state === previous) return;
		if (!this.state.playing) this.stopClock();
		else if (!previous.playing || action.type !== "tick") this.startClock();
		this.listeners.forEach((listener) => listener());
	}

	private startClock(): void {
		this.stopClock();
		this.timer = this.timers.setInterval(() => this.dispatch({ type: "tick" }), AUTOPLAY_INTERVAL_MS);
	}

	private stopClock(): void {
		if (this.timer !== null) this.timers.clearInterval(this.timer);
		this.timer = null;
	}
}

export function useTour(): { state: TourState; controller: TourController } {
	const [controller] = useState(() => new TourController());
	useEffect(() => controller.dispose, [controller]);
	const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
	return { state, controller };
}
