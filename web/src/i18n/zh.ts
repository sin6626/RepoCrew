import type { Dict } from "./en";

export const zh = {
	languages: {
		en: "English",
		zh: "中文",
		ja: "日本語",
		ko: "한국어",
	},
	errors: {
		invalid_input: "请输入公开的 GitHub 仓库，例如 pallets/flask 或 https://github.com/pallets/flask。",
		repo_not_found: "仓库不存在，或不是公开仓库。",
		repo_empty: "这是一个空仓库。",
		repo_no_code: "这个仓库没有可分析的源码。",
		github_rate_limited: "GitHub 正在限流，请 {seconds} 秒后再试。",
		github_unavailable: "GitHub 暂时没有响应。",
		backend_unavailable: "分析服务暂时离线，预设和已缓存的结果照常可看。",
		agent_timeout: "有一位专家没有按时回应。",
		llm_unavailable: "语言模型暂时不可用。",
		llm_invalid_output: "模型的回答没有通过校验，结果未发布。",
		client_rate_limited: "你的网络最近发起的分析较多，请 {seconds} 秒后再试。",
	},
	actions: {
		edit_input: "修改地址",
		pick_preset: "打开预设仓库",
		use_cached: "查看缓存结果",
		retry: "重试",
		wait: "等待 {seconds} 秒",
	},
} satisfies Dict;
