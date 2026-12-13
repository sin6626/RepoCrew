import { Tooltip as BaseTooltip } from "@base-ui/react/tooltip";
import type { ReactElement } from "react";

// Adapted from shadcn's Base UI tooltip (base-nova) onto the drawing tokens: ink label on paper, no arrow, no shadow.
export const TooltipProvider = BaseTooltip.Provider;

export function Tooltip({ label, side = "bottom", children }: { label: string; side?: "top" | "bottom" | "left" | "right"; children: ReactElement }) {
	return (
		<BaseTooltip.Root>
			<BaseTooltip.Trigger render={children} />
			<BaseTooltip.Portal>
				<BaseTooltip.Positioner side={side} sideOffset={8} className="z-50">
					<BaseTooltip.Popup className="rounded-xs bg-ink-1 px-2 py-1 text-12 text-paper transition-opacity duration-100 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0">
						{label}
					</BaseTooltip.Popup>
				</BaseTooltip.Positioner>
			</BaseTooltip.Portal>
		</BaseTooltip.Root>
	);
}
