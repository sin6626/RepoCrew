import { describe, expect, it, vi } from "vitest";
import { AUTOPLAY_INTERVAL_MS, IDLE_TOUR, TourController, canGoBack, canGoForward, currentStep, tourReducer } from "./tour";
import { flask } from "./testFixtures";

const viewport = { x: -120, y: 40, zoom: 0.8 };

function fakeClock() {
	let callback: (() => void) | null = null;
	const timers = {
		setInterval: vi.fn((tick: () => void) => ((callback = tick), 1)),
		clearInterval: vi.fn(() => void (callback = null)),
	};
	return { timers, tick: () => callback?.(), running: () => callback !== null };
}

describe("tourReducer (V1-05)", () => {
	it("starts on step 1 where Previous is unavailable", () => {
		const state = tourReducer(IDLE_TOUR, { type: "enter", viewport });
		expect([state.step, canGoBack(state), canGoForward(state)]).toEqual([1, false, true]);
		expect(tourReducer(state, { type: "prev" }).step).toBe(1);
	});

	it("has exactly five steps", () => {
		let state = tourReducer(IDLE_TOUR, { type: "enter", viewport });
		for (let i = 0; i < 8; i += 1) state = tourReducer(state, { type: "next" });
		expect([state.step, canGoForward(state)]).toEqual([5, false]);
		expect(currentStep(flask("en").map, state)?.index).toBe(5);
	});

	it("ignores everything while inactive", () => {
		expect(tourReducer(IDLE_TOUR, { type: "next" })).toBe(IDLE_TOUR);
		expect(currentStep(flask("en").map, IDLE_TOUR)).toBeNull();
	});
});

describe("TourController", () => {
	it("autoplays every 5 s and stops on step 5", () => {
		const clock = fakeClock();
		const tour = new TourController(clock.timers);
		tour.enter(viewport);
		tour.play();
		expect(clock.timers.setInterval).toHaveBeenCalledWith(expect.any(Function), AUTOPLAY_INTERVAL_MS);
		for (let i = 0; i < 4; i += 1) clock.tick();
		expect(tour.getSnapshot()).toMatchObject({ step: 5, playing: false });
		expect(clock.running()).toBe(false);
		tour.play();
		expect(tour.getSnapshot().playing).toBe(false);
	});

	it("pauses the moment a node is clicked", () => {
		const clock = fakeClock();
		const tour = new TourController(clock.timers);
		tour.enter(viewport);
		tour.toggle();
		clock.tick();
		tour.nodeClick();
		expect(tour.getSnapshot()).toMatchObject({ step: 2, playing: false });
		expect(clock.running()).toBe(false);
	});

	it("restarts the clock after a manual step so each step keeps its full 5 s", () => {
		const clock = fakeClock();
		const tour = new TourController(clock.timers);
		tour.enter(viewport);
		tour.play();
		tour.next();
		expect(clock.timers.setInterval).toHaveBeenCalledTimes(2);
		expect(clock.timers.clearInterval).toHaveBeenCalledTimes(1);
	});

	it("hands back the viewport it was entered with", () => {
		const clock = fakeClock();
		const tour = new TourController(clock.timers);
		const listener = vi.fn();
		tour.subscribe(listener);
		tour.enter(viewport);
		tour.next();
		tour.play();
		expect(tour.exit()).toEqual(viewport);
		expect(tour.getSnapshot()).toEqual(IDLE_TOUR);
		expect(clock.running()).toBe(false);
		expect(listener).toHaveBeenCalledTimes(4);
	});
});
