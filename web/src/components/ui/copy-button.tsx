import { Check, Copy } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Tooltip } from "./tooltip";

/**
 * Copies `text`. Only the icon changes on success (the label and width stay put), and a polite live region
 * announces it, so the button never moves under a repeated click.
 */
export function CopyButton({ text, label, copiedLabel, className, children }: { text: string; label: string; copiedLabel: string; className: string; children?: ReactNode }) {
	const [copied, setCopied] = useState(false);
	useEffect(() => {
		if (!copied) return;
		const timer = setTimeout(() => setCopied(false), 1500);
		return () => clearTimeout(timer);
	}, [copied]);

	return (
		<Tooltip label={copied ? copiedLabel : label}>
			<button
				type="button"
				aria-label={children ? undefined : label}
				onClick={() => {
					navigator.clipboard.writeText(text).then(
						() => setCopied(true),
						() => setCopied(false),
					);
				}}
				className={className}
			>
				{copied ? <Check aria-hidden className="size-3.5 shrink-0 text-approve-green" /> : <Copy aria-hidden className="size-3.5 shrink-0" />}
				{children}
				<span aria-live="polite" className="sr-only">
					{copied ? copiedLabel : ""}
				</span>
			</button>
		</Tooltip>
	);
}
