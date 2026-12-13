import type { Dict } from "./en";

export const ko = {
	languages: {
		en: "English",
		zh: "中文",
		ja: "日本語",
		ko: "한국어",
	},
	errors: {
		invalid_input: "공개 GitHub 저장소를 입력해 주세요. 예: pallets/flask, https://github.com/pallets/flask",
		repo_not_found: "저장소가 없거나 공개 저장소가 아닙니다.",
		repo_empty: "비어 있는 저장소입니다.",
		repo_no_code: "이 저장소에는 분석할 소스 코드가 없습니다.",
		github_rate_limited: "GitHub 요청 한도에 걸렸습니다. {seconds}초 후에 다시 시도해 주세요.",
		github_unavailable: "GitHub가 지금 응답하지 않습니다.",
		backend_unavailable: "분석 서비스가 잠시 오프라인입니다. 프리셋과 캐시된 결과는 계속 볼 수 있습니다.",
		agent_timeout: "에이전트 하나가 제시간에 응답하지 않았습니다.",
		llm_unavailable: "언어 모델을 지금 사용할 수 없습니다.",
		llm_invalid_output: "모델의 답변이 검증을 통과하지 못해 결과를 게시하지 않았습니다.",
		client_rate_limited: "사용 중인 네트워크에서 분석 요청이 너무 많습니다. {seconds}초 후에 다시 시도해 주세요.",
	},
	actions: {
		edit_input: "주소 수정",
		pick_preset: "프리셋 열기",
		use_cached: "캐시된 결과 보기",
		retry: "다시 시도",
		wait: "{seconds}초 기다리기",
	},
} satisfies Dict;
