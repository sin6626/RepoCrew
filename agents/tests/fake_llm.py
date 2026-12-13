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
		text = "{not json" if bad_json else json.dumps(reply_for(body), ensure_ascii=False)
		response = web.StreamResponse(headers={"Content-Type": "text/event-stream"})
		await response.prepare(request)
		for start in range(0, len(text), 400):
			await asyncio.sleep(delay)
			chunk = {"id": "fake", "object": "chat.completion.chunk", "created": 0, "model": body["model"], "choices": [{"index": 0, "delta": {"content": text[start : start + 400]}, "finish_reason": None}]}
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
