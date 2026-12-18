import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { buildGraph } from "../../lib/graph";
import { fileUrl } from "../../lib/links";
import { flask } from "../../lib/testFixtures";
import { isQuickPeekEscape, QuickPeek } from "./QuickPeek";
import { drawerNodeId, EMPTY_SELECTION, openDrawer, peekNodeId, selectedNodeId, selectFromMap } from "./selection";

const analysis = flask("en");
const graph = buildGraph({ map: analysis.map, audit: analysis.audit, excerpts: analysis.excerpts });

describe("map selection state machine", () => {
	const [first, second] = graph.nodes;

	test("clicking a module node opens Quick Peek while keeping the Detail drawer closed", () => {
		const next = selectFromMap(EMPTY_SELECTION, first.id, { tourActive: false });
		expect(next).toEqual({ mode: "peek", nodeId: first.id });
		expect(selectedNodeId(next)).toBe(first.id);
		expect(peekNodeId(next, { tourActive: false, listing: false })).toBe(first.id);
		expect(drawerNodeId(next)).toBeNull();
	});

	test("clicking another module swaps Quick Peek without opening the drawer", () => {
		const peeked = selectFromMap(EMPTY_SELECTION, first.id, { tourActive: false });
		const swapped = selectFromMap(peeked, second.id, { tourActive: false });
		expect(swapped).toEqual({ mode: "peek", nodeId: second.id });
		expect(drawerNodeId(swapped)).toBeNull();
	});

	test("clicking a file chip in Quick Peek opens the Detail drawer focused on that file and hides Quick Peek", () => {
		const peeked = selectFromMap(EMPTY_SELECTION, first.id, { tourActive: false });
		const filePath = first.data.node.files[0].path;
		const opened = openDrawer(peeked, first.id, filePath);
		expect(opened).toEqual({ mode: "drawer", nodeId: first.id, activeFile: filePath, fileSeq: 1 });
		expect(drawerNodeId(opened)).toBe(first.id);
		expect(peekNodeId(opened, { tourActive: false, listing: false })).toBeNull();
	});

	test("clicking Inspect & Ask opens the Detail drawer and hides Quick Peek", () => {
		const peeked = selectFromMap(EMPTY_SELECTION, first.id, { tourActive: false });
		const opened = openDrawer(peeked, first.id);
		expect(opened).toEqual({ mode: "drawer", nodeId: first.id, activeFile: null, fileSeq: 0 });
		expect(drawerNodeId(opened)).toBe(first.id);
		expect(peekNodeId(opened, { tourActive: false, listing: false })).toBeNull();
	});

	test("when the Detail drawer is already open, clicking another map node swaps the drawer directly", () => {
		const opened = openDrawer(EMPTY_SELECTION, first.id, first.data.node.files[0].path);
		const swapped = selectFromMap(opened, second.id, { tourActive: false });
		expect(swapped.mode).toBe("drawer");
		expect(drawerNodeId(swapped)).toBe(second.id);
		expect(peekNodeId(swapped, { tourActive: false, listing: false })).toBeNull();
	});

	test("during an active Guided Tour, Quick Peek is suppressed so it never overlaps the Tour bar", () => {
		const peeked = selectFromMap(EMPTY_SELECTION, first.id, { tourActive: false });
		expect(peekNodeId(peeked, { tourActive: true, listing: false })).toBeNull();
		const clickedInTour = selectFromMap(EMPTY_SELECTION, first.id, { tourActive: true });
		expect(clickedInTour.mode).toBe("drawer");
		expect(peekNodeId(clickedInTour, { tourActive: true, listing: false })).toBeNull();
	});

	test("pane click or close clears Quick Peek and selection", () => {
		const peeked = selectFromMap(EMPTY_SELECTION, first.id, { tourActive: false });
		const dismissed = selectFromMap(peeked, null, { tourActive: false });
		expect(dismissed).toEqual(EMPTY_SELECTION);
		expect(selectedNodeId(dismissed)).toBeNull();
		expect(peekNodeId(dismissed, { tourActive: false, listing: false })).toBeNull();
	});
});

describe("QuickPeek component", () => {
	test("renders module name, layer badge, summary, all key file chips with GitHub links, Inspect & Ask and close button", () => {
		const target = graph.nodes.find((node) => node.data.node.files.length >= 2) ?? graph.nodes[0];
		const layer = graph.layerOf(target.id);
		const html = renderToStaticMarkup(
			<QuickPeek
				node={target.data.node}
				layer={layer}
				repo={analysis.repo}
				lang="en"
				onInspectFile={() => {}}
				onInspectModule={() => {}}
				onClose={() => {}}
			/>,
		);

		expect(html).toContain('data-quick-peek=""');
		expect(html).toContain(target.data.node.label);
		expect(html).toContain(`Layer ${layer}`);
		expect(html).toContain("Inspect &amp; Ask");
		expect(html).toContain('aria-label="Close quick peek"');
		for (const file of target.data.node.files) {
			expect(html).toContain(file.path);
			expect(html).toContain(`href="${fileUrl(analysis.repo, file)}"`);
			expect(html).toContain('rel="noopener noreferrer"');
		}
	});

	test("Escape key dismisses Quick Peek unless already prevented", () => {
		expect(isQuickPeekEscape({ key: "Escape", defaultPrevented: false, target: null })).toBe(true);
		expect(isQuickPeekEscape({ key: "Escape", defaultPrevented: true, target: null })).toBe(false);
		expect(isQuickPeekEscape({ key: "Enter", defaultPrevented: false, target: null })).toBe(false);
	});
});
