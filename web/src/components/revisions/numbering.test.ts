import { expect, test } from "vitest";
import type { AuditReport, Finding } from "../../lib/contract.gen";
import { numberFindings, revisionMarks } from "./numbering";

const finding = (id: string, type: Finding["type"], severity: Finding["severity"], nodeIds: string[]): Finding => ({ id, type, severity, nodeIds, category: "structure", title: id, detail: id, evidence: [] });

test("risks are numbered by severity, highlights follow unnumbered, and marks map to nodes", () => {
	const audit: AuditReport = {
		headline: "",
		findings: [finding("h1", "highlight", null, ["a"]), finding("low", "risk", "low", ["a"]), finding("high", "risk", "high", ["a", "b"]), finding("mid", "risk", "medium", [])],
	};
	const revisions = numberFindings(audit);
	expect(revisions.map((revision) => `${revision.finding.id}:${revision.mark}`)).toEqual(["high:1", "mid:2", "low:3", "h1:null"]);
	expect(Object.fromEntries(revisionMarks(revisions))).toEqual({ a: [1, 3], b: [1] });
});
