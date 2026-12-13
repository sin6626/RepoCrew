// Logic-layer keys (languages, errors, actions) come from Main; UI keys follow. Every key exists in all four files.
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
	theme: {
		toDark: "Switch to Blueprint",
		toLight: "Switch to Paper",
	},
	topbar: {
		home: "RepoCrew home",
		language: "Language",
	},
	home: {
		title: "Map any public GitHub repository",
		lede: "Three agents on Fetch.ai read the real source. Scout surveys the files, Architect draws the system and a 5-step tour, Auditor marks strengths and risks.",
		field: "Repository",
		placeholder: "owner/repo",
		hint: "owner/repo or a github.com link. Branch links use the default branch.",
		submit: "Analyze",
		presets: "Preset drawings",
		preset: {
			uagents: "Python · Fetch.ai agent framework",
			flask: "Python · web framework",
			hono: "TypeScript · web framework for the edge",
			umami: "TypeScript · privacy-focused web analytics",
		},
		crew: {
			title: "Agents on Fetch.ai",
			scout: "Surveyed",
			architect: "Drawn",
			auditor: "Checked",
			profile: "{name} on Agentverse",
		},
	},
	tour: {
		treeRef: "Branch links are analyzed on the default branch.",
		phase: {
			idle: "Waiting",
			resolving: "Loading",
			scouting: "Surveying",
			analyzing: "Drawing and checking",
			localizing: "Translating",
			cached: "Replay",
			stale: "Replay, older commit",
			done: "Live",
			partial: "Partial",
			failed: "Failed",
		},
	},
	notFound: {
		title: "No drawing at this address",
		back: "Back to the start",
	},
};

export type Dict = typeof en;
