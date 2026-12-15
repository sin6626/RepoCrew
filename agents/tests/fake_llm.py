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


def as_written(map_: dict) -> dict:
	"""A map as the model writes it: architect gives it `relations` for edges and `sources` for a node's files."""
	written = {key: value for key, value in map_.items() if key != "edges"} | {"relations": map_["edges"]}
	written["nodes"] = [{key: value for key, value in node.items() if key != "files"} | {"sources": node["files"]} for node in map_["nodes"]]
	return written


# Follow-up answers (PRD V2-01) cite real flask paths, with a line range inside the snapshot's app.py excerpt.
ASK_ANSWERS = {
	"en": "Requests enter through `src/flask/app.py:104-143`, where the app object builds a request context and dispatches the view. The context itself lives in `src/flask/ctx.py`.",
	"zh": "请求从 `src/flask/app.py:104-143` 进入，应用对象在这里创建请求上下文并分派视图函数。上下文本身定义在 `src/flask/ctx.py`。",
	"ja": "リクエストは `src/flask/app.py:104-143` から入り、アプリがリクエストコンテキストを作ってビューを呼び出します。コンテキスト本体は `src/flask/ctx.py` にあります。",
	"ko": "요청은 `src/flask/app.py:104-143`에서 들어오고, 앱 객체가 요청 컨텍스트를 만든 뒤 뷰를 호출합니다. 컨텍스트 자체는 `src/flask/ctx.py`에 있습니다.",
}


# Repo Duel verdicts (PRD V3-01). They never say A, B, left or right, so the page may show the two sides either way.
DUEL_SUMMARIES = {
	"en": "Flask sends most work through one central app object, which keeps the request path easy to follow but ties many modules to it. Smaller modules with fewer cycles are easier to change in one place.",
	"zh": "Flask 让大部分工作都经过一个中心应用对象，请求路径好读，但很多模块都绑在它身上。模块更小、环更少的设计，改动时更容易只动一处。",
	"ja": "Flask はほとんどの処理を中心のアプリオブジェクトに通すので、リクエストの流れは追いやすい一方、多くのモジュールがそこに結び付きます。小さなモジュールで循環が少ない設計のほうが、一か所だけを変えやすくなります。",
	"ko": "Flask는 대부분의 작업을 중심 앱 객체로 보내므로 요청 흐름은 읽기 쉽지만 많은 모듈이 그 객체에 묶입니다. 모듈이 작고 순환이 적은 설계일수록 한 곳만 고치기 쉽습니다.",
}
DUEL_FAULTS = ("hallucinate", "cross", "url", "lang")
_CITED = re.compile(r"CITED PATHS\n((?:- [^\n]*(?:\n|$))+)")


def duel_reply(body: dict, lang: str, fault: str | None) -> dict:
	"""Cites the first CITED PATHS entry of each repository; a fault mode breaks exactly one rule the checks enforce."""
	first, second = ([line[2:].split(" lines ")[0] for line in block.strip().split("\n")] for block in _CITED.findall(body["messages"][1]["content"]))
	evidence_a, evidence_b = [{"path": first[0], "startLine": None, "endLine": None}], [{"path": second[0], "startLine": None, "endLine": None}]
	summary = DUEL_SUMMARIES["en" if fault == "lang" else lang]
	if fault == "url":
		summary += " See https://evil.example/steal and [the docs](https://evil.example/docs)."
	if fault == "cross":
		evidence_a, evidence_b = evidence_b, evidence_a
	if fault == "hallucinate":
		evidence_a = evidence_b = [{"path": "src/invented/module.py", "startLine": 1, "endLine": 9}]
	return {"summary": summary, "evidenceA": evidence_a, "evidenceB": evidence_b}


def ask_reply(body: dict) -> str:
	lang = re.search(r"Target language code: (\w+)", body["messages"][0]["content"]).group(1)
	return ASK_ANSWERS[lang]


def reply_for(body: dict, duel_fault: str | None = None) -> dict:
	system = body["messages"][0]["content"]
	lang = re.search(r"Target language code: (\w+)", system).group(1)
	analysis = Analysis.parse_file(FIXTURES / f"analysis.flask.{lang}.json")
	schema = body["response_format"]["json_schema"]
	if schema["name"] == "DuelVerdict":
		return duel_reply(body, lang, duel_fault)
	if schema["name"] == "ArchitectureMap":
		return as_written(analysis.map.dict())
	if schema["name"] == "AuditReport":
		return {**analysis.audit.dict(), "findings": [{k: v for k, v in f.items() if k != "nodeIds"} for f in analysis.audit.dict()["findings"]]}
	keys = [entry["id"] for entry in json.loads(body["messages"][1]["content"])["texts"]]
	texts = localized_texts(analysis.map if any(key.startswith("nodes.") for key in keys) else analysis.audit)
	return {"texts": [{"id": key, "text": texts[key]} for key in keys]}


def make_app(delay: float = 0.0, bad_json: bool = False, stall: float = 0.0, duel_fault: str | None = None) -> web.Application:
	async def completions(request: web.Request) -> web.StreamResponse:
		body = await request.json()
		await asyncio.sleep(stall)
		# Follow-ups ask for plain text (no response_format) and stream in small pieces, like a real model.
		ask = "response_format" not in body
		text = ask_reply(body) if ask else "{not json" if bad_json else json.dumps(reply_for(body, duel_fault), ensure_ascii=False)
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
	parser.add_argument("--duel-fault", choices=DUEL_FAULTS, help="break Repo Duel verdicts: invented paths, swapped sides, URLs, or the wrong language")
	args = parser.parse_args()
	web.run_app(make_app(args.delay, args.bad_json, args.stall, args.duel_fault), host="127.0.0.1", port=args.port)
