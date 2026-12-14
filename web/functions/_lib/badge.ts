// PRD V2-03: the README badge. Pure, so it is unit-tested; the route only reads KV.
import { type KvRead, readJson } from "./kv";

export const BADGE_MAX_BYTES = 5 * 1024;

export function escapeXml(text: string): string {
	return text.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[char]!);
}

export interface BadgeCounts {
	modules: number;
	findings: number;
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

interface StoredAnalysis {
	map?: { nodes?: unknown[] };
	audit?: { findings?: unknown[] } | null;
}

/**
 * KV only: the first language with an analysis. A README view never starts an analysis. When KV itself fails (an
 * outage, or the free tier's daily read limit) the badge reads "explore" instead of breaking every README it is in.
 */
export async function findCounts(read: KvRead, owner: string, repo: string): Promise<BadgeCounts | null> {
	try {
		for (const lang of ["en", "zh", "ja", "ko"]) {
			const analysis = await readJson<StoredAnalysis>(read, await read(`latest:${owner.toLowerCase()}/${repo.toLowerCase()}:${lang}`));
			if (analysis?.map?.nodes) return { modules: analysis.map.nodes.length, findings: analysis.audit?.findings?.length ?? 0 };
		}
	} catch {
		return null;
	}
	return null;
}

export function badgeText(counts: BadgeCounts | null): string {
	return counts ? `${plural(counts.modules, "module")} · ${plural(counts.findings, "finding")}` : "explore";
}

// Approximate width of 11px Verdana-like text; generous enough that labels never clip.
const textWidth = (text: string) => Math.ceil([...text].length * 6.6) + 12;

/** A two-part badge in the drafting-table palette: ink-blue label, paper-white value with an ink outline. */
export function renderBadge(counts: BadgeCounts | null): string {
	const label = "RepoCrew";
	const value = badgeText(counts);
	const left = textWidth(label);
	const right = textWidth(value);
	const width = left + right;
	const title = escapeXml(`${label}: ${value}`);
	return [
		`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="20" viewBox="0 0 ${width} 20" role="img" aria-label="${title}">`,
		`<title>${title}</title>`,
		`<rect width="${width}" height="20" rx="2" fill="#F4F2EC"/>`,
		`<rect width="${left}" height="20" rx="2" fill="#0E2136"/>`,
		`<rect x="0.5" y="0.5" width="${width - 1}" height="19" rx="2" fill="none" stroke="#0E2136"/>`,
		`<g font-family="IBM Plex Mono,Menlo,Consolas,monospace" font-size="11" text-anchor="middle">`,
		`<text x="${left / 2}" y="14" fill="#F4F2EC">${escapeXml(label)}</text>`,
		`<text x="${left + right / 2}" y="14" fill="#0E2136">${escapeXml(value)}</text>`,
		`</g></svg>`,
	].join("");
}
