export interface Padding {
	top: number;
	right: number;
	bottom: number;
	left: number;
}

/**
 * A panel in a corner of the canvas: which corner, and how far it reaches in from that side (`x`) and from that top or
 * bottom edge (`y`), with the gap the drawing keeps from it. A panel that is not shown reaches 0.
 */
export interface CornerPanel {
	left: boolean;
	top: boolean;
	x: number;
	y: number;
}

const NO_INK: Padding = { top: 0, right: 0, bottom: 0, left: 0 };

/**
 * Fit padding that keeps the drawing clear of the panels in the canvas corners. The drawing clears each panel either
 * by staying below (or above) it or beside it; of all those ways, the one that lets it be drawn largest wins, the first
 * on a tie (all below and above). So a drawing that fits beside the revision table is not squeezed under it, and a
 * long one still runs the full width. `ink` is what the cards draw past their bounds (revision clouds), in flow px: it
 * shrinks with the zoom, so it is added at the winning zoom, and a fit of the cards with this padding lands on it.
 */
export function clearPadding(
	drawing: { width: number; height: number },
	canvas: { width: number; height: number },
	panels: readonly CornerPanel[],
	base: Padding,
	maxZoom: number,
	ink: Padding = NO_INK,
): Padding {
	let best = base;
	let most = -Infinity;
	for (let beside = 0; beside < 1 << panels.length; beside++) {
		const padding = { ...base };
		panels.forEach((panel, index) => {
			const side = beside & (1 << index) ? (panel.left ? "left" : "right") : panel.top ? "top" : "bottom";
			padding[side] = Math.max(padding[side], side === "left" || side === "right" ? panel.x : panel.y);
		});
		const zoom = Math.min(
			(canvas.width - padding.left - padding.right) / (drawing.width + ink.left + ink.right),
			(canvas.height - padding.top - padding.bottom) / (drawing.height + ink.top + ink.bottom),
			maxZoom,
		);
		if (zoom > most) {
			most = zoom;
			best = padding;
		}
	}
	const scale = Math.max(most, 0);
	return { top: best.top + Math.ceil(ink.top * scale), right: best.right + Math.ceil(ink.right * scale), bottom: best.bottom + Math.ceil(ink.bottom * scale), left: best.left + Math.ceil(ink.left * scale) };
}

export interface HiddenFitState {
	/** Structure id of the mounted drawing; changes when another commit alters the node set. */
	structure: string;
	/** True when this structure first mounted hidden behind the List view and still needs one initial fit. */
	pending: boolean;
}

export const INITIAL_HIDDEN_FIT: HiddenFitState = { structure: "", pending: false };

/**
 * Records whether a drawing mounted behind the mobile List view still owes one initial fit when first revealed.
 * Later List <-> Map switches for the same structure keep `pending` false so the user's pan and zoom are preserved.
 */
export function syncHiddenFit(state: HiddenFitState, structure: string, listing: boolean): HiddenFitState {
	if (!structure) return INITIAL_HIDDEN_FIT;
	if (state.structure !== structure) return { structure, pending: listing };
	return state;
}

/** Clears the pending initial fit only after the visible fit has actually run. */
export function completeHiddenFit(state: HiddenFitState): HiddenFitState {
	return state.pending ? { ...state, pending: false } : state;
}
