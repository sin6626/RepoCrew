import { useEffect, useMemo, useState, type CSSProperties } from "react";
import type { ThemedToken } from "shiki/core";
import type { Excerpt } from "../../lib/contract.gen";
import { highlightLines } from "../../theme/shiki";

// tokens.css colors every `.shiki span` from --shiki-light / --shiki-dark; plain text and line numbers set theirs here.
const PLAIN = { "--shiki-light": "var(--ink-1)", "--shiki-dark": "var(--ink-1)" } as CSSProperties;
const NUMBER = { "--shiki-light": "var(--ink-3)", "--shiki-dark": "var(--ink-3)" } as CSSProperties;

function linesOf(content: string): string[] {
	const lines = content.split("\n");
	return lines.length > 1 && lines.at(-1) === "" ? lines.slice(0, -1) : lines;
}

/**
 * An excerpt the Scout read, numbered from `startLine`, with every line an Auditor finding cites marked `data-cited`
 * (6.3, Diffs-style: 2px Auditor rule and a faint ground, no box). It renders as plain text at once and gains colors
 * when its grammar arrives, with the same lines, so nothing reflows. Highlighting never depends on the theme: a theme
 * switch keeps these DOM nodes and only CSS changes.
 */
export function CodeExcerpt({ excerpt, cited }: { excerpt: Excerpt; cited: readonly number[] }) {
	const lines = useMemo(() => linesOf(excerpt.content), [excerpt.content]);
	const [tokens, setTokens] = useState<ThemedToken[][] | null>(null);
	useEffect(() => {
		let current = true;
		highlightLines(lines.join("\n"), excerpt.path).then(
			(result) => current && setTokens(result),
			() => undefined, // an unsupported grammar stays plain text
		);
		return () => {
			current = false;
		};
	}, [lines, excerpt.path]);
	const citedSet = new Set(cited);

	return (
		<pre style={PLAIN} className="shiki overflow-x-auto py-2 font-mono text-12 leading-5 [scrollbar-width:thin]">
			<code className="block min-w-max">
				{lines.map((line, index) => {
					const number = excerpt.startLine + index;
					return (
						<span key={number} className="line flex pr-3" data-cited={citedSet.has(number) ? "" : undefined}>
							<span style={NUMBER} className="w-12 shrink-0 pr-3 text-right tabular-nums select-none">
								{number}
							</span>
							<span className="whitespace-pre">
								{tokens?.[index]
									? tokens[index].map((token, position) => (
											<span key={position} style={token.htmlStyle as CSSProperties}>
												{token.content}
											</span>
										))
									: line}
							</span>
						</span>
					);
				})}
			</code>
		</pre>
	);
}
