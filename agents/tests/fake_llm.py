import argparse
import asyncio
import json
import re
import sys
from pathlib import Path

from aiohttp import web

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from repocrew.models import Analysis
from repocrew.validate import localized_texts

FIXTURES = Path(__file__).resolve().parents[2] / "shared" / "fixtures"


# Follow-up answers (PRD V2-01) cite real flask paths, with a line range inside the snapshot's app.py excerpt.
ASK_ANSWERS = {
	"en": "Requests enter through `src/flask/app.py:104-143`, where the app object builds a request context and dispatches the view. The context itself lives in `src/flask/ctx.py`.",
	"zh": "请求从 `src/flask/app.py:104-143` 进入，应用对象在这里创建请求上下文并分派视图函数。上下文本身定义在 `src/flask/ctx.py`。",
	"ja": "リクエストは `src/flask/app.py:104-143` から入り、アプリがリクエストコンテキストを作ってビューを呼び出します。コンテキスト本体は `src/flask/ctx.py` にあります。",
	"ko": "요청은 `src/flask/app.py:104-143`에서 들어오고, 앱 객체가 요청 컨텍스트를 만든 뒤 뷰를 호출합니다. 컨텍스트 자체는 `src/flask/ctx.py`에 있습니다.",
}


def ask_reply(body: dict) -> str:
	lang = re.search(r"Target language code: (\w+)", body["messages"][0]["content"]).group(1)
	return ASK_ANSWERS[lang]


def reply_for(body: dict) -> dict:
	system = body["messages"][0]["content"]
	lang = re.search(r"Target language code: (\w+)", system).group(1)
	analysis = Analysis.parse_file(FIXTURES / f"analysis.flask.{lang}.json")
	schema = body["response_format"]["json_schema"]
	if schema["name"] == "ArchitectureMap":
		return analysis.map.dict()
	if schema["name"] == "AuditReport":
		return {**analysis.audit.dict(), "findings": [{k: v for k, v in f.items() if k != "nodeIds"} for f in analysis.audit.dict()["findings"]]}
	keys = schema["schema"]["required"]
	texts = localized_texts(analysis.map if "nodes.0.label" in keys else analysis.audit)
	return {key: texts[key] for key in keys}


def make_app(delay: float = 0.0, bad_json: bool = False, stall: float = 0.0) -> web.Application:
	async def completions(request: web.Request) -> web.StreamResponse:
		body = await request.json()
		await asyncio.sleep(stall)
		# Follow-ups ask for plain text (no response_format) and stream in small pieces, like a real model.
		ask = "response_format" not in body
		text = ask_reply(body) if ask else "{not json" if bad_json else json.dumps(reply_for(body), ensure_ascii=False)
		size = 24 if ask else 400
		response = web.StreamResponse(headers={"Content-Type": "text/event-stream"})
		await response.prepare(request)
		for start in range(0, len(text), size):
			await asyncio.sleep(delay)
			chunk = {"id": "fake", "object": "chat.completion.chunk", "created": 0, "model": body["model"], "choices": [{"index": 0, "delta": {"content": text[start : start + size]}, "finish_reason": None}]}
			await response.write(f"data: {json.dumps(chunk)}\n\n".encode())
		await response.write(b"data: [DONE]\n\n")
		return response

	app = web.Application()
	app.router.add_post("/v1/chat/completions", completions)
	return app


if __name__ == "__main__":
	parser = argparse.ArgumentParser(description="OpenAI-compatible streaming fake that replays shared/fixtures.")
	parser.add_argument("--port", type=int, default=8799)
	parser.add_argument("--delay", type=float, default=0.0, help="seconds between streamed chunks")
	parser.add_argument("--bad-json", action="store_true", help="stream text that is not JSON")
	parser.add_argument("--stall", type=float, default=0.0, help="seconds to wait before the first token")
	args = parser.parse_args()
	web.run_app(make_app(args.delay, args.bad_json, args.stall), host="127.0.0.1", port=args.port)
