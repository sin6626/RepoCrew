import type { RunResponse } from "./contract.gen";
import type { DictKey } from "./i18n";

export type ErrorCode = NonNullable<RunResponse["error"]>;
export type RecoveryAction = "edit_input" | "pick_preset" | "use_cached" | "retry" | "wait";

export interface Recovery {
	message: DictKey;
	actions: readonly RecoveryAction[];
	/** Show `retryAfterSec` as a countdown. */
	countdown: boolean;
}

// PRD 5.7. The mapped type makes a new ErrorCode in contract.gen.ts a compile error until it is handled here.
export const RECOVERY: { readonly [Code in ErrorCode]: Recovery & { message: `errors.${Code}` } } = {
	invalid_input: { message: "errors.invalid_input", actions: ["edit_input"], countdown: false },
	repo_not_found: { message: "errors.repo_not_found", actions: ["edit_input", "pick_preset"], countdown: false },
	repo_empty: { message: "errors.repo_empty", actions: ["edit_input"], countdown: false },
	repo_no_code: { message: "errors.repo_no_code", actions: ["edit_input", "pick_preset"], countdown: false },
	github_rate_limited: { message: "errors.github_rate_limited", actions: ["use_cached", "pick_preset"], countdown: true },
	github_unavailable: { message: "errors.github_unavailable", actions: ["retry"], countdown: false },
	backend_unavailable: { message: "errors.backend_unavailable", actions: ["pick_preset", "retry"], countdown: false },
	agent_timeout: { message: "errors.agent_timeout", actions: ["retry"], countdown: false },
	llm_unavailable: { message: "errors.llm_unavailable", actions: ["retry"], countdown: false },
	llm_invalid_output: { message: "errors.llm_invalid_output", actions: ["retry"], countdown: false },
	client_rate_limited: { message: "errors.client_rate_limited", actions: ["wait", "use_cached"], countdown: true },
};

export const ERROR_CODES = Object.keys(RECOVERY) as ErrorCode[];

export function recoveryFor(code: ErrorCode): Recovery {
	return RECOVERY[code];
}

export function actionKey(action: RecoveryAction): DictKey {
	return `actions.${action}`;
}
