import { Check, Copy } from "lucide-react";
import type { ReactNode } from "react";
import { Tooltip } from "./tooltip";
import { useCopy } from "./use-copy";

/**
 * Copies `text`. Only the icon changes on success (the label and width stay put), and a polite live region
 * announces it, so the button never moves under a repeated click.
 */
export function CopyButton({ text, label, copiedLabel, className, children }: { text: string; label: string; copiedLabel: string; className: string; children?: ReactNode }) {
	const [status, copy] = useCopy();
	const copied = status === "copied";

	return (
		<Tooltip label={copied ? copiedLabel : label}>
			<button type="button" aria-label={children ? undefined : label} onClick={() => copy(text)} className={className}>
				{copied ? <Check aria-hidden className="size-3.5 shrink-0 text-approve-green" /> : <Copy aria-hidden className="size-3.5 shrink-0" />}
				{children}
				<span aria-live="polite" className="sr-only">
					{copied ? copiedLabel : ""}
				</span>
			</button>
		</Tooltip>
	);
}
