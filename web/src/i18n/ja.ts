import type { Dict } from "./en";

export const ja = {
	languages: {
		en: "English",
		zh: "中文",
		ja: "日本語",
		ko: "한국어",
	},
	errors: {
		invalid_input: "公開 GitHub リポジトリを入力してください。例：pallets/flask、https://github.com/pallets/flask",
		repo_not_found: "リポジトリが存在しないか、公開されていません。",
		repo_empty: "このリポジトリは空です。",
		repo_no_code: "このリポジトリには分析できるソースコードがありません。",
		github_rate_limited: "GitHub のレート制限中です。{seconds} 秒後にもう一度お試しください。",
		github_unavailable: "GitHub が現在応答していません。",
		backend_unavailable: "分析サービスは一時的にオフラインです。プリセットとキャッシュ済みの結果は引き続き表示できます。",
		agent_timeout: "エージェントの 1 体が時間内に応答しませんでした。",
		llm_unavailable: "言語モデルが現在利用できません。",
		llm_invalid_output: "モデルの回答が検証に通らなかったため、結果は公開されていません。",
		client_rate_limited: "お使いのネットワークからの分析リクエストが多すぎます。{seconds} 秒後にもう一度お試しください。",
	},
	actions: {
		edit_input: "アドレスを修正",
		pick_preset: "プリセットを開く",
		use_cached: "キャッシュ結果を見る",
		retry: "再試行",
		wait: "{seconds} 秒待つ",
	},
	theme: {
		toDark: "青焼きに切り替え",
		toLight: "白図面に切り替え",
	},
	topbar: {
		home: "RepoCrew ホーム",
		language: "言語",
	},
	home: {
		title: "公開 GitHub リポジトリをシステム図に",
		lede: "Fetch.ai 上の 3 つのエージェントが実際のソースを読みます。Scout が測量し、Architect がシステム図と 5 ステップのツアーを描き、Auditor が長所とリスクに印を付けます。",
		field: "リポジトリ",
		placeholder: "owner/repo",
		hint: "owner/repo または github.com のリンク。ブランチのリンクはデフォルトブランチで解析します。",
		submit: "解析する",
		presets: "プリセット図面",
		preset: {
			uagents: "Python · Fetch.ai のエージェントフレームワーク",
			flask: "Python · Web フレームワーク",
			hono: "TypeScript · エッジ向け Web フレームワーク",
			umami: "TypeScript · プライバシー重視のアクセス解析",
		},
		crew: {
			title: "Fetch.ai 上のエージェント",
			scout: "測量",
			architect: "作図",
			auditor: "検図",
			profile: "Agentverse の {name} プロフィール",
		},
	},
	tour: {
		treeRef: "ブランチのリンクはデフォルトブランチで解析しました。",
		phase: {
			idle: "待機中",
			resolving: "読み込み中",
			scouting: "測量中",
			analyzing: "作図と検図の最中",
			localizing: "翻訳中",
			cached: "リプレイ",
			stale: "リプレイ、古いコミット",
			done: "ライブ",
			partial: "一部完了",
			failed: "失敗",
		},
	},
	notFound: {
		title: "このアドレスに図面はありません",
		back: "トップに戻る",
	},
} satisfies Dict;
