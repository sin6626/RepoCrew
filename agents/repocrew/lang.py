import re
from collections.abc import Iterable

from repocrew.models import Lang

SITE_URL = "https://repocrew.sin6626.me"

_HANGUL = re.compile(r"[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]")
_KANA = re.compile(r"[\u3040-\u30ff\u31f0-\u31ff\uff66-\uff9f]")
_HAN = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]")
_CODE_SPAN = re.compile(r"`[^`]*`")
_WHITESPACE = re.compile(r"\s+")


def detect_chat_lang(text: str) -> Lang:
	if _HANGUL.search(text):
		return "ko"
	if _KANA.search(text):
		return "ja"
	if _HAN.search(text):
		return "zh"
	return "en"


_USAGE: dict[Lang, str] = {
	"en": f"""**RepoCrew** turns any public GitHub repository into an interactive system map, a 5-step guided tour, and a code review.
A crew of three Fetch.ai agents does the work: **Scout** reads the real source on GitHub, **Architect** draws the architecture with ASI:One, and **Auditor** points out highlights and risks. Every finding cites a real file.

Send me a public repository, for example:
- `analyze https://github.com/pallets/flask`
- `expressjs/express`

Explore the map and ask follow-up questions on the web: {SITE_URL}""",
	"zh": f"""**RepoCrew** 把任意公开 GitHub 仓库变成可交互的系统漫游图、5 步导览和代码评审。
三位 Fetch.ai 专家分工干活：**Scout** 从 GitHub 读取真实源码，**Architect** 用 ASI:One 画出架构，**Auditor** 指出亮点和槽点。每条结论都引用真实文件。

发给我一个公开仓库，例如：
- `analyze https://github.com/pallets/flask`
- `expressjs/express`

在网页上看漫游图、继续追问：{SITE_URL}""",
	"ja": f"""**RepoCrew** は、公開 GitHub リポジトリをインタラクティブなシステムマップ、5 ステップのガイドツアー、コードレビューに変えます。
3 体の Fetch.ai エージェントが分担します。**Scout** が GitHub から実際のソースを読み、**Architect** が ASI:One でアーキテクチャを描き、**Auditor** が良い点とリスクを指摘します。すべての指摘は実在するファイルを引用します。

公開リポジトリを送ってください。例：
- `analyze https://github.com/pallets/flask`
- `expressjs/express`

マップの閲覧と追加の質問はウェブで：{SITE_URL}""",
	"ko": f"""**RepoCrew**는 공개 GitHub 저장소를 인터랙티브 시스템 맵, 5단계 가이드 투어, 코드 리뷰로 바꿔 줍니다.
세 명의 Fetch.ai 에이전트가 나눠서 일합니다. **Scout**는 GitHub에서 실제 소스를 읽고, **Architect**는 ASI:One으로 아키텍처를 그리고, **Auditor**는 장점과 위험을 짚습니다. 모든 지적은 실제 파일을 인용합니다.

공개 저장소를 보내 주세요. 예:
- `analyze https://github.com/pallets/flask`
- `expressjs/express`

맵 탐색과 추가 질문은 웹에서: {SITE_URL}""",
}


def usage_text(lang: Lang) -> str:
	return _USAGE[lang]


def language_ok(texts: Iterable[str], lang: Lang) -> bool:
	text = "".join(_WHITESPACE.sub("", _CODE_SPAN.sub("", t)) for t in texts)
	if not text:
		return False
	han = len(_HAN.findall(text)) / len(text)
	kana = len(_KANA.findall(text)) / len(text)
	hangul = len(_HANGUL.findall(text)) / len(text)
	if lang == "en":
		return han + kana + hangul <= 0.10
	if lang == "zh":
		return han >= 0.20 and kana + hangul <= 0.10
	if lang == "ja":
		return kana >= 0.15
	return hangul >= 0.20


NATIVE_NAMES: dict[Lang, str] = {"en": "English", "zh": "中文", "ja": "日本語", "ko": "한국어"}

_STAGE_LINES: dict[str, dict[Lang, str]] = {
	"scout_started": {
		"en": "Reading `{repo}@{sha}` from GitHub.",
		"zh": "正在从 GitHub 读取 `{repo}@{sha}`。",
		"ja": "GitHub から `{repo}@{sha}` を読み込んでいます。",
		"ko": "GitHub에서 `{repo}@{sha}`를 읽는 중입니다.",
	},
	"scout_done": {
		"en": "Read `{repo}@{sha}`: {files} files, {language} {share}, entry `{entry}`.",
		"zh": "已读取 `{repo}@{sha}`：{files} 个文件，{language} 占 {share}，入口 `{entry}`。",
		"ja": "`{repo}@{sha}` を読みました。ファイル {files} 件、{language} {share}、入口は `{entry}` です。",
		"ko": "`{repo}@{sha}`를 읽었습니다. 파일 {files}개, {language} {share}, 진입점 `{entry}`.",
	},
	"architect_started": {
		"en": "Drawing the system map from the source.",
		"zh": "正在根据源码绘制系统图。",
		"ja": "ソースからシステムマップを描いています。",
		"ko": "소스로 시스템 맵을 그리는 중입니다.",
	},
	"auditor_started": {
		"en": "Reviewing the same source for highlights and risks.",
		"zh": "正在审查同一批源码的亮点和风险。",
		"ja": "同じソースの良い点とリスクをレビューしています。",
		"ko": "같은 소스의 장점과 위험을 검토하는 중입니다.",
	},
	"architect_done": {
		"en": "{headline} {nodes} modules, {edges} data flows.",
		"zh": "{headline} 共 {nodes} 个模块，{edges} 条数据流。",
		"ja": "{headline} モジュール {nodes} 個、データフロー {edges} 本。",
		"ko": "{headline} 모듈 {nodes}개, 데이터 흐름 {edges}개.",
	},
	"auditor_done": {
		"en": "{headline} {highlights} highlights, {risks} risks.",
		"zh": "{headline} 亮点 {highlights} 条，风险 {risks} 条。",
		"ja": "{headline} 良い点 {highlights} 件、リスク {risks} 件。",
		"ko": "{headline} 장점 {highlights}개, 위험 {risks}개.",
	},
	"architect_localize_started": {
		"en": "Translating the map into {language}.",
		"zh": "正在把系统图翻译成{language}。",
		"ja": "システムマップを{language}に翻訳しています。",
		"ko": "시스템 맵을 {language}로 번역하는 중입니다.",
	},
	"auditor_localize_started": {
		"en": "Translating the review into {language}.",
		"zh": "正在把评审翻译成{language}。",
		"ja": "レビューを{language}に翻訳しています。",
		"ko": "리뷰를 {language}로 번역하는 중입니다.",
	},
	"architect_localize_done": {
		"en": "Map translated: {nodes} modules, {edges} data flows.",
		"zh": "系统图已翻译：{nodes} 个模块，{edges} 条数据流。",
		"ja": "システムマップを翻訳しました。モジュール {nodes} 個、データフロー {edges} 本。",
		"ko": "시스템 맵 번역 완료: 모듈 {nodes}개, 데이터 흐름 {edges}개.",
	},
	"auditor_localize_done": {
		"en": "Review translated: {findings} findings.",
		"zh": "评审已翻译：{findings} 条发现。",
		"ja": "レビューを翻訳しました。指摘 {findings} 件。",
		"ko": "리뷰 번역 완료: 지적 {findings}개.",
	},
	"ask_started": {
		"en": "{agent} is looking into your question.",
		"zh": "{agent} 正在研究你的问题。",
		"ja": "{agent} があなたの質問を調べています。",
		"ko": "{agent}가 질문을 살펴보고 있습니다.",
	},
	"duel_side_cached": {
		"en": "`{repo}`: map ready from the cache, {nodes} modules, {edges} data flows.",
		"zh": "`{repo}`：缓存里已有系统图，{nodes} 个模块，{edges} 条数据流。",
		"ja": "`{repo}`：キャッシュ済みのシステムマップ、モジュール {nodes} 個、データフロー {edges} 本。",
		"ko": "`{repo}`: 캐시된 시스템 맵, 모듈 {nodes}개, 데이터 흐름 {edges}개.",
	},
	"duel_started": {
		"en": "Comparing the architecture of `{a}` and `{b}`.",
		"zh": "正在对比 `{a}` 和 `{b}` 的架构。",
		"ja": "`{a}` と `{b}` のアーキテクチャを比較しています。",
		"ko": "`{a}`, `{b}` 두 저장소의 아키텍처를 비교하는 중입니다.",
	},
	"duel_done": {
		"en": "{summary} Evidence: {evidence_a} files in `{a}`, {evidence_b} in `{b}`.",
		"zh": "{summary} 证据：`{a}` {evidence_a} 个文件，`{b}` {evidence_b} 个文件。",
		"ja": "{summary} 根拠：`{a}` のファイル {evidence_a} 件、`{b}` のファイル {evidence_b} 件。",
		"ko": "{summary} 근거: `{a}` 파일 {evidence_a}개, `{b}` 파일 {evidence_b}개.",
	},
	"timeout": {
		"en": "{agent} did not answer within {seconds} seconds.",
		"zh": "{agent} 在 {seconds} 秒内没有回应。",
		"ja": "{agent} は {seconds} 秒以内に応答しませんでした。",
		"ko": "{agent}가 {seconds}초 안에 응답하지 않았습니다.",
	},
	"failed": {
		"en": "{agent} could not finish: {error}.",
		"zh": "{agent} 未能完成：{error}。",
		"ja": "{agent} は完了できませんでした：{error}。",
		"ko": "{agent}가 완료하지 못했습니다: {error}.",
	},
}


def stage_line(key: str, lang: Lang, **values) -> str:
	return _STAGE_LINES[key][lang].format(**values)
