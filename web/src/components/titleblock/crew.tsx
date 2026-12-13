import { Circle, Square, Triangle, type LucideIcon } from "lucide-react";
import type { StageName } from "../../lib/run";

// TechStack 6.6: each expert is a shape and a pen color, so the crew reads the same without color.
export const CREW: Record<StageName, { name: string; Mark: LucideIcon; pen: string }> = {
	scout: { name: "Scout", Mark: Triangle, pen: "text-pen-scout" },
	architect: { name: "Architect", Mark: Square, pen: "text-pen-architect" },
	auditor: { name: "Auditor", Mark: Circle, pen: "text-pen-auditor" },
};

export function CrewMark({ stage, className = "size-2.5" }: { stage: StageName; className?: string }) {
	const { Mark, pen } = CREW[stage];
	return <Mark aria-hidden strokeWidth={0} className={`shrink-0 fill-current ${pen} ${className}`} />;
}

export function shortAddress(address: string): string {
	return `${address.slice(0, 7)}…${address.slice(-3)}`;
}
