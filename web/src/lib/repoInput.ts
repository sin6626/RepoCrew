// PRD V1-01, kept identical to agents/repocrew/github.py: a protocol or `www.` only counts in front of `github.com/`.
export const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
export const NAME = /^[A-Za-z0-9._-]{1,100}$/;
const INPUT = /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/)?([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?(?:\/tree\/(\S+))?\/?$/;

export interface RepoTarget {
	owner: string;
	repo: string;
}

export type RepoInput = (RepoTarget & { ok: true; ref: string | null }) | { ok: false; error: "invalid_input" };

/** Parses what the user typed. `ref` is set for `/tree/<ref>` links, which are still analyzed on the default branch. */
export function parseRepoInput(text: string): RepoInput {
	const match = INPUT.exec(text.trim());
	if (!match) return { ok: false, error: "invalid_input" };
	const [, owner, repo, ref] = match;
	if (!isRepoTarget(owner, repo)) return { ok: false, error: "invalid_input" };
	return { ok: true, owner: owner.toLowerCase(), repo: repo.toLowerCase(), ref: ref ?? null };
}

export function isRepoTarget(owner: string, repo: string): boolean {
	return OWNER.test(owner) && NAME.test(repo) && repo !== "." && repo !== "..";
}
