import { describe, expect, it, vi } from "vitest";
import { AUTOPLAY_INTERVAL_MS, IDLE_TOUR, TourController, canGoBack, canGoForward, currentStep, tourReducer } from "./tour";
import type { ArchitectureMap } from "./contract.gen";
import { computeMapMetrics } from "./duel";
import { buildGraph } from "./graph";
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

describe("a single-file repository map (README.md and agent.py)", () => {
	const fileRef = (startLine: number, endLine: number) => ({ path: "agent.py", startLine, endLine });
	const tinyMap = (modules: number): ArchitectureMap => {
		const ids = ["messages", "agent-setup", "quotes"].slice(0, modules);
		const ranges: [number, number][] = [[1, 6], [9, 15], [18, 20]];
		return {
			headline: "A single-file Fetch.ai agent that answers with quotes.",
			nodes: ids.map((id, i) => ({ id, kind: "service", label: id, summary: `The ${id} part of agent.py.`, files: [fileRef(...ranges[i])] })),
			edges: ids.slice(1).map((id, i) => ({ id: `e${i + 1}`, from: ids[i], to: id, kind: "calls", label: "uses", evidence: [{ path: "agent.py" }] })),
			tour: [1, 2, 3, 4, 5].map((index) => ({ index: index as 1 | 2 | 3 | 4 | 5, title: `Step ${index}`, narration: "Read this part of the agent.", focusNodeIds: [ids[(index - 1) % modules]], focusEdgeIds: [] })),
		};
	};

	it.each([3, 1])("lays out %i module(s) of one file and walks all 5 tour steps", (modules) => {
		const map = tinyMap(modules);
		const graph = buildGraph({ map });
		expect(graph.nodes).toHaveLength(modules);
		expect(graph.edges).toHaveLength(modules - 1);
		expect(new Set(graph.nodes.map((node) => `${node.position.x},${node.position.y}`)).size).toBe(modules);
		expect(graph.neighborhood("messages").nodeIds.has("messages")).toBe(true);
		let state = tourReducer(IDLE_TOUR, { type: "enter", viewport: { x: 0, y: 0, zoom: 1 } });
		const seen: string[][] = [];
		for (let step = 1; step <= 5; step += 1) {
			seen.push(currentStep(map, state)!.focusNodeIds);
			state = tourReducer(state, { type: "next" });
		}
		expect(seen.flat().every((id) => map.nodes.some((node) => node.id === id))).toBe(true);
		expect(state.step).toBe(5);
	});

	it("computes the duel metrics of a one-file map without dividing by zero", () => {
		expect(computeMapMetrics(tinyMap(3))).toEqual({ nodeCount: 3, edgeCount: 2, couplingRatio: 0.67, maxInDegree: 1, maxOutDegree: 1, cycleCount: 0 });
		expect(computeMapMetrics(tinyMap(1))).toEqual({ nodeCount: 1, edgeCount: 0, couplingRatio: 0, maxInDegree: 0, maxOutDegree: 0, cycleCount: 0 });
	});
});
