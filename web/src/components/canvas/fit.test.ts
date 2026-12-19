import { describe, expect, it } from "vitest";
import { clearPadding, completeHiddenFit, INITIAL_HIDDEN_FIT, syncHiddenFit, type CornerPanel, type Padding } from "./fit";

// /tour at 1440x900, as measured: the notes top left, the revision table top right, the title block bottom right and
// the zoom controls bottom left, each with its 16px gap.
const CANVAS = { width: 1440, height: 804 };
const PANELS: CornerPanel[] = [
	{ left: true, top: true, x: 512, y: 226 },
	{ left: false, top: true, x: 412, y: 334 },
	{ left: false, top: false, x: 412, y: 214 },
	{ left: true, top: false, x: 64, y: 152 },
];
const BASE = { top: 32, right: 32, bottom: 32, left: 32 };
const CLOUDS = { top: 28, right: 21, bottom: 21, left: 21 };
const FLASK = { width: 961, height: 536 };

/** React Flow's fit of the cards with this padding: its zoom, and the box the cards and their ink take on screen. */
function fit(drawing: { width: number; height: number }, padding: Padding, ink: Padding = { top: 0, right: 0, bottom: 0, left: 0 }) {
	const width = CANVAS.width - padding.left - padding.right;
	const height = CANVAS.height - padding.top - padding.bottom;
	const zoom = Math.min(width / drawing.width, height / drawing.height, 1.25);
	const left = padding.left + (width - drawing.width * zoom) / 2;
	const top = padding.top + (height - drawing.height * zoom) / 2;
	return { zoom, box: { left: left - ink.left * zoom, top: top - ink.top * zoom, right: left + (drawing.width + ink.right) * zoom, bottom: top + (drawing.height + ink.bottom) * zoom } };
}

/** The box stays on the canvas and out of every panel, gap included. */
function clear(box: { left: number; top: number; right: number; bottom: number }) {
	expect(box.left).toBeGreaterThanOrEqual(0);
	expect(box.top).toBeGreaterThanOrEqual(0);
	expect(box.right).toBeLessThanOrEqual(CANVAS.width);
	expect(box.bottom).toBeLessThanOrEqual(CANVAS.height);
	for (const panel of PANELS) {
		const outside = panel.left ? box.left >= panel.x : box.right <= CANVAS.width - panel.x;
		const past = panel.top ? box.top >= panel.y : box.bottom <= CANVAS.height - panel.y;
		expect(outside || past).toBe(true);
	}
}

describe("clearPadding", () => {
	it("fits a three-column drawing beside the revision table and the title block, not under them", () => {
		const padding = clearPadding(FLASK, CANVAS, PANELS, BASE, 1.25);
		expect(padding).toEqual({ top: 226, right: 412, bottom: 32, left: 64 });
		const { zoom, box } = fit(FLASK, padding);
		expect(zoom).toBeGreaterThan(0.95);
		clear(box);
	});

	it("leaves the revision clouds room at the zoom they are drawn at", () => {
		const { zoom, box } = fit(FLASK, clearPadding(FLASK, CANVAS, PANELS, BASE, 1.25, CLOUDS), CLOUDS);
		expect(zoom).toBeGreaterThan(0.9);
		clear(box);
	});

	it("runs a long drawing the full width, below the top panels and above the bottom ones", () => {
		const chain = { width: 2761, height: 536 };
		const padding = clearPadding(chain, CANVAS, PANELS, BASE, 1.25, CLOUDS);
		expect(padding.left).toBeLessThan(PANELS[3].x);
		expect(padding.right).toBeLessThan(PANELS[1].x);
		clear(fit(chain, padding, CLOUDS).box);
	});

	it("keeps a small drawing below and above every panel once it reaches the largest zoom", () => {
		const one = { width: 240, height: 88 };
		const { zoom, box } = fit(one, clearPadding(one, CANVAS, PANELS, BASE, 1.25, CLOUDS), CLOUDS);
		expect(zoom).toBe(1.25);
		clear(box);
	});
});

describe("hidden initial fit tracking", () => {
	it("marks one pending fit when a drawing mounts behind List, keeps it until completed, and skips refit on later List <-> Map switches", () => {
		const loading = syncHiddenFit(INITIAL_HIDDEN_FIT, "", false);
		expect(loading.pending).toBe(false);

		const mountedHidden = syncHiddenFit(loading, "cli,app", true);
		expect(mountedHidden).toEqual({ structure: "cli,app", pending: true });

		// Even if an effect re-runs before the first rAF finishes, pending stays true so the initial fit is not dropped.
		const revealedBeforeComplete = syncHiddenFit(mountedHidden, "cli,app", false);
		expect(revealedBeforeComplete.pending).toBe(true);

		const afterFirstFit = completeHiddenFit(revealedBeforeComplete);
		expect(afterFirstFit).toEqual({ structure: "cli,app", pending: false });

		// Subsequent List <-> Map toggles for the same structure never request another refit, preserving user pan/zoom.
		const backToList = syncHiddenFit(afterFirstFit, "cli,app", true);
		const backToMap = syncHiddenFit(backToList, "cli,app", false);
		expect(backToMap.pending).toBe(false);

		// A new commit structure arriving while in List schedules one fresh fit again.
		const newStructure = syncHiddenFit(backToList, "cli,app,auth", true);
		expect(newStructure).toEqual({ structure: "cli,app,auth", pending: true });
	});

	it("does not request a hidden refit when the drawing mounts directly on Map", () => {
		const mountedVisible = syncHiddenFit(INITIAL_HIDDEN_FIT, "cli,app", false);
		expect(mountedVisible.pending).toBe(false);
		expect(syncHiddenFit(mountedVisible, "cli,app", true).pending).toBe(false);
		expect(syncHiddenFit(mountedVisible, "cli,app", false).pending).toBe(false);
	});
});
