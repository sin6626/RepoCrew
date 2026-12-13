import re
from typing import Literal

Lang = Literal["zh", "en", "ja", "ko"]

SITE_URL = "https://repocrew.sin6626.me"

_HANGUL = re.compile(r"[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]")
_KANA = re.compile(r"[\u3040-\u30ff\u31f0-\u31ff\uff66-\uff9f]")
_HAN = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]")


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
