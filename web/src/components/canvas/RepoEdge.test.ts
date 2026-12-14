import { getBezierPath, Position } from "@xyflow/react";
import { expect, test } from "vitest";
import { labelPoint } from "./RepoEdge";

// Cards are 240 wide with 120 between ranks: rank 0 spans 0-240, rank 1 360-600, rank 2 720-960. Handles stick out 2.
const edge = (sourceRight: number, sourceY: number, targetLeft: number, targetY: number) => {
	const [path] = getBezierPath({ sourceX: sourceRight + 2, sourceY, targetX: targetLeft - 2, targetY, sourcePosition: Position.Right, targetPosition: Position.Left });
	return labelPoint(path, sourceRight + 2);
};
const inGap = ([x]: [number, number]) => [300, 660].some((center) => Math.abs(x - center) < 0.5);

test("a label sits in the middle of a gap between ranks, never over a column of cards", () => {
	// Neighbouring ranks, forward: the gap between them.
	expect(edge(240, 44, 360, 200)?.[0]).toBeCloseTo(300, 0);
	// Two ranks apart: the midpoint would be over rank 1; the label goes to a gap instead.
	expect(inGap(edge(240, 44, 720, 300)!)).toBe(true);
	// Backward (a cycle dagre turned around): the curve loops over both cards; the label still lands in the gap.
	expect(edge(600, 44, 0, 300)?.[0]).toBeCloseTo(300, 0);
});
