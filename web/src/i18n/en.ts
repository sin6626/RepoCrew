// Logic-layer keys only (error codes, recovery actions, language names). UI tasks add their own keys in all four files.
export const en = {
	languages: {
		en: "English",
		zh: "中文",
		ja: "日本語",
		ko: "한국어",
	},
	errors: {
		invalid_input: "Enter a public GitHub repository, for example pallets/flask or https://github.com/pallets/flask.",
		repo_not_found: "This repository does not exist or is not public.",
		repo_empty: "This repository is empty.",
		repo_no_code: "This repository has no source code to analyze.",
		github_rate_limited: "GitHub is rate-limiting requests. Try again in {seconds} seconds.",
		github_unavailable: "GitHub is not responding right now.",
		backend_unavailable: "The analysis service is temporarily offline. Presets and cached results still open.",
		agent_timeout: "An agent did not answer in time.",
		llm_unavailable: "The language model is unavailable right now.",
		llm_invalid_output: "The model's answer failed validation, so nothing was published.",
		client_rate_limited: "Too many analyses from your network. Try again in {seconds} seconds.",
	},
	actions: {
		edit_input: "Edit the address",
		pick_preset: "Open a preset",
		use_cached: "Use the cached result",
		retry: "Retry",
		wait: "Wait {seconds} s",
	},
};

export type Dict = typeof en;
