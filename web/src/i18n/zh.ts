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
	theme: {
		toDark: "切换到蓝晒夜图",
		toLight: "切换到暖白图纸",
	},
	topbar: {
		home: "RepoCrew 首页",
		language: "语言",
	},
	home: {
		title: "把公开 GitHub 仓库画成系统图",
		lede: "三位运行在 Fetch.ai 上的专家读真实源码：Scout 测绘文件，Architect 绘制系统图和 5 步导览，Auditor 圈出亮点和槽点。",
		field: "仓库",
		placeholder: "owner/repo",
		hint: "支持 owner/repo 或 github.com 链接；分支链接按默认分支分析。",
		submit: "开始分析",
		presets: "预设图纸",
		preset: {
			uagents: "Python · Fetch.ai 的 Agent 框架",
			flask: "Python · Web 框架",
			hono: "TypeScript · 面向边缘运行时的 Web 框架",
			umami: "TypeScript · 注重隐私的网站统计",
		},
		crew: {
			title: "Fetch.ai 上的专家",
			scout: "测绘",
			architect: "绘制",
			auditor: "审核",
			profile: "{name} 的 Agentverse 资料页",
		},
	},
	tour: {
		treeRef: "分支链接已按默认分支分析。",
		phase: {
			idle: "等待中",
			resolving: "加载中",
			scouting: "测绘中",
			analyzing: "绘制与审核中",
			localizing: "翻译中",
			cached: "回放",
			stale: "回放，旧 commit",
			done: "实时",
			partial: "部分完成",
			failed: "失败",
		},
	},
	notFound: {
		title: "这个地址没有图纸",
		back: "回到首页",
	},
} satisfies Dict;
