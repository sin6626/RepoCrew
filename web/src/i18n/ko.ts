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
	theme: {
		toDark: "청사진으로 전환",
		toLight: "백지 도면으로 전환",
	},
	topbar: {
		home: "RepoCrew 홈",
		language: "언어",
	},
	home: {
		title: "공개 GitHub 저장소를 시스템 도면으로",
		lede: "Fetch.ai에서 실행되는 세 에이전트가 실제 소스를 읽습니다. Scout가 파일을 측량하고, Architect가 시스템 도면과 5단계 투어를 그리고, Auditor가 장점과 위험을 표시합니다.",
		field: "저장소",
		placeholder: "owner/repo",
		hint: "owner/repo 또는 github.com 링크. 브랜치 링크는 기본 브랜치로 분석합니다.",
		submit: "분석하기",
		presets: "준비된 도면",
		preset: {
			uagents: "Python · Fetch.ai 에이전트 프레임워크",
			flask: "Python · 웹 프레임워크",
			hono: "TypeScript · 엣지용 웹 프레임워크",
			umami: "TypeScript · 개인정보 중심 웹 분석",
		},
		crew: {
			title: "Fetch.ai의 에이전트",
			scout: "측량",
			architect: "제도",
			auditor: "검토",
			profile: "Agentverse의 {name} 프로필",
		},
	},
	tour: {
		treeRef: "브랜치 링크는 기본 브랜치로 분석했습니다.",
		phase: {
			idle: "대기 중",
			resolving: "불러오는 중",
			scouting: "측량 중",
			analyzing: "제도와 검토 중",
			localizing: "번역 중",
			cached: "다시 보기",
			stale: "다시 보기, 이전 커밋",
			done: "실시간",
			partial: "일부 완료",
			failed: "실패",
		},
	},
	notFound: {
		title: "이 주소에는 도면이 없습니다",
		back: "처음으로",
	},
} satisfies Dict;
