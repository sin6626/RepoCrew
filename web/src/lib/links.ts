import type { FileRef, RepoMeta } from "./contract.gen";

const GITHUB = "https://github.com";
export const ASI_ONE_CHAT_URL = "https://asi1.ai/ai/repocrew";

export type PinnedRepo = Pick<RepoMeta, "owner" | "name" | "commitSha">;

function encodePath(path: string): string {
	return path.split("/").map(encodeURIComponent).join("/");
}

/** `#L12`, `#L12-L30`, or nothing. A missing start falls back to the end line, so no `#Lnull-L10` ever appears. */
export function lineAnchor(ref: Pick<FileRef, "startLine" | "endLine">): string {
	const start = ref.startLine ?? null;
	const end = ref.endLine ?? null;
	if (start === null) return end === null ? "" : `#L${end}`;
	if (end === null || end <= start) return `#L${start}`;
	return `#L${start}-L${end}`;
}

/** PRD V7: links are pinned to the analyzed commit and built from the path, never taken from LLM text. */
export function fileUrl(repo: PinnedRepo, ref: FileRef): string {
	return `${GITHUB}/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}/blob/${encodeURIComponent(repo.commitSha)}/${encodePath(ref.path)}${lineAnchor(ref)}`;
}

export function agentProfileUrl(address: string): string {
	return `https://agentverse.ai/agents/details/${encodeURIComponent(address)}/profile`;
}

/** V1-07: the prompt the result page offers to copy next to the ASI:One link. */
export function chatPrompt(owner: string, repo: string): string {
	return `analyze ${owner}/${repo}`;
}
