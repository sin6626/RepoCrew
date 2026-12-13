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
} satisfies Dict;
