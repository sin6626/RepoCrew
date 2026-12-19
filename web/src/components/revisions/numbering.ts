import type { AuditReport, Finding } from "../../lib/contract.gen";

export interface Revision {
	finding: Finding;
	/** Risks are numbered △1, △2… by severity; highlights carry a ✓ and no number. */
	mark: number | null;
}

const SEVERITY = { high: 0, medium: 1, low: 2 } as const;

export type RiskSeverity = keyof typeof SEVERITY;

/** One numbering for the revision table and the revision clouds on the drawing, so △n always means the same finding. */
export function numberFindings(audit: AuditReport): Revision[] {
	const risks = audit.findings
		.filter((finding) => finding.type === "risk")
		.map((finding, order) => ({ finding, order }))
		.sort((a, b) => SEVERITY[a.finding.severity ?? "low"] - SEVERITY[b.finding.severity ?? "low"] || a.order - b.order)
		.map(({ finding }, index) => ({ finding, mark: index + 1 }));
	const highlights = audit.findings.filter((finding) => finding.type === "highlight").map((finding) => ({ finding, mark: null }));
	return [...risks, ...highlights];
}

/** The △ numbers each node carries: the nodes a revision cloud circles on the drawing (6.6). */
export function revisionMarks(revisions: readonly Revision[]): Map<string, number[]> {
	const marks = new Map<string, number[]>();
	for (const { finding, mark } of revisions) {
		if (mark === null) continue;
		for (const nodeId of new Set(finding.nodeIds ?? [])) marks.set(nodeId, [...(marks.get(nodeId) ?? []), mark]);
	}
	return marks;
}

/** Highest risk severity (`high` > `medium` > `low`) attached to each node, used to highlight high-risk nodes. */
export function nodeRiskSeverity(revisions: readonly Revision[]): Map<string, RiskSeverity> {
	const levels = new Map<string, RiskSeverity>();
	for (const { finding, mark } of revisions) {
		if (mark === null) continue;
		const severity: RiskSeverity = finding.severity ?? "low";
		for (const nodeId of new Set(finding.nodeIds ?? [])) {
			const previous = levels.get(nodeId);
			if (!previous || SEVERITY[severity] < SEVERITY[previous]) levels.set(nodeId, severity);
		}
	}
	return levels;
}
