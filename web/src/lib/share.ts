import type { Analysis } from "./contract.gen";
import { t, type Lang } from "./i18n";
import { tourHref } from "./route";

export const SITE_ORIGIN = "https://repocrew.sin6626.me";
/** PRD V2-04: the copied summary stays within 2000 characters (UTF-16 code units, the strictest count). */
export const SUMMARY_MAX_CHARS = 2000;

interface RepoName {
	owner: string;
	name: string;
}

/** PRD V2-02: the link carries `lang` and `sha`, so the receiver sees the same commit (localized if needed). */
export function shareUrl(repo: RepoName, lang: Lang, sha: string, origin: string = SITE_ORIGIN): string {
	return `${origin.replace(/\/+$/, "")}${tourHref(repo.owner, repo.name, { lang, sha })}`;
}

/** PRD V2-03, exactly: the badge image links to the tour page. */
export function badgeMarkdown(repo: RepoName): string {
	const path = `${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
	return `[![Explore with RepoCrew](${SITE_ORIGIN}/badge/${path}.svg)](${SITE_ORIGIN}/tour/${path})`;
}

/** Cuts at a code point boundary (never half a surrogate pair) and keeps inline code spans paired. */
export function clip(text: string, max: number): string {
	if (text.length <= max) return text;
	let kept = "";
	for (const point of text) {
		if (kept.length + point.length > max - 1) break;
		kept += point;
	}
	if ((kept.match(/`/g)?.length ?? 0) % 2) kept = kept.slice(0, kept.lastIndexOf("`"));
	return `${kept.trimEnd()}…`;
}

const code = (path: string) => `\`${path.replace(/`/g, "")}\``;

/**
 * PRD V2-04: `fullName@short sha`, the one-line overview, every node with one file, the first 3 findings with evidence,
 * and the share link. Over 2000 characters, whole lines drop from the end (never half a line, so no broken code span or
 * link) and the share link always stays.
 */
export function summaryMarkdown(analysis: Analysis, lang: Lang, shareLink: string = shareUrl(analysis.repo, lang, analysis.repo.commitSha)): string {
	const footer = `[${t("share.openTour", {}, lang)}](${shareLink})`;
	const budget = SUMMARY_MAX_CHARS - footer.length - 2;
	if (budget <= 0) return footer;
	const title = `### ${t("share.summaryTitle", {}, lang)} · ${analysis.repo.fullName}@${analysis.repo.commitSha.slice(0, 7)}`;
	const lines = [clip(title, budget), "", clip(analysis.map.headline, Math.max(budget - title.length - 2, 1))];
	const optional: string[] = ["", `**${t("share.modules", {}, lang)}**`];
	for (const node of analysis.map.nodes) optional.push(`- ${node.label} · ${node.files[0] ? code(node.files[0].path) : ""}`.trimEnd());
	const findings = analysis.audit?.findings.slice(0, 3) ?? [];
	if (findings.length) {
		optional.push("", `**${t("share.findings", {}, lang)}**`);
		for (const finding of findings) {
			const kind = t(finding.type === "highlight" ? "share.highlight" : "share.risk", {}, lang);
			optional.push(`- ${kind} · ${finding.title} · ${finding.evidence[0] ? code(finding.evidence[0].path) : ""}`.trimEnd());
		}
	}
	let body = lines.join("\n");
	for (const line of optional) {
		if (body.length + 1 + line.length > budget) break;
		body += `\n${line}`;
	}
	body = body.replace(/(\n\*\*[^\n]*\*\*)?\n*$/, ""); // no section heading left without items
	return `${body}\n\n${footer}`;
}
