export type NodeSelection =
	| { mode: "none" }
	| { mode: "peek"; nodeId: string }
	| { mode: "drawer"; nodeId: string; activeFile: string | null; fileSeq: number };

export const EMPTY_SELECTION: NodeSelection = { mode: "none" };

/**
 * Transitions the map selection when a module node is clicked (or cleared via pane click / Esc).
 * While the Detail drawer is closed and Guided Tour is inactive, clicking a module opens the in-map
 * Key Files Quick Peek instead of covering the canvas with the drawer. If the drawer is already open,
 * clicking another module swaps the drawer directly so Quick Peek never doubles up with it. During an
 * active Guided Tour, clicking a module opens the Detail drawer directly so Quick Peek never overlaps
 * the bottom Tour bar.
 */
export function selectFromMap(state: NodeSelection, nodeId: string | null, options: { tourActive: boolean }): NodeSelection {
	if (!nodeId) return EMPTY_SELECTION;
	if (state.mode === "drawer") {
		return { mode: "drawer", nodeId, activeFile: null, fileSeq: state.fileSeq };
	}
	if (options.tourActive) {
		return { mode: "drawer", nodeId, activeFile: null, fileSeq: 0 };
	}
	return { mode: "peek", nodeId };
}

/**
 * Opens the full Detail drawer for a module, optionally focusing a specific key file in the code viewer.
 * Used by Quick Peek ("Inspect & Ask" or a file chip), List view cards/file chips, Revisions findings,
 * and Ask / upstream / downstream navigation.
 */
export function openDrawer(state: NodeSelection, nodeId: string, filePath: string | null = null): NodeSelection {
	const prevSeq = state.mode === "drawer" ? state.fileSeq : 0;
	return {
		mode: "drawer",
		nodeId,
		activeFile: filePath,
		fileSeq: filePath ? prevSeq + 1 : prevSeq,
	};
}

export function selectedNodeId(state: NodeSelection): string | null {
	return state.mode === "none" ? null : state.nodeId;
}

export function peekNodeId(state: NodeSelection, options: { tourActive: boolean; listing: boolean }): string | null {
	if (options.tourActive || options.listing || state.mode !== "peek") return null;
	return state.nodeId;
}

export function drawerNodeId(state: NodeSelection): string | null {
	return state.mode === "drawer" ? state.nodeId : null;
}
