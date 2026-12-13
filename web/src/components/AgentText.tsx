/**
 * PRD 8.4: LLM text is plain text. The only format is `inline code` in backticks; nothing becomes a link or HTML,
 * so a URL in an agent's line stays inert text.
 */
export function AgentText({ text, className }: { text: string; className?: string }) {
	const parts = text.split(/(`[^`\n]+`)/);
	return (
		<span className={className}>
			{parts.map((part, index) =>
				index % 2 === 1 ? (
					<code key={index} className="rounded-xs bg-ink-1/6 px-0.5 font-mono text-[0.92em] [overflow-wrap:anywhere]">
						{part.slice(1, -1)}
					</code>
				) : (
					part
				),
			)}
		</span>
	);
}
