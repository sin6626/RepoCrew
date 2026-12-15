import asyncio
import json
import logging

import httpx
import pytest
import respx

from repocrew.llm import LLM, Endpoint, LLMError, endpoints_from_env, strict_json_schema, texts_schema
from repocrew.models import ArchitectureMap, AuditReport
from repocrew.validate import InvalidOutput

PRIMARY = Endpoint("asi-one", "https://asi.test/v1", "key-a", "asi1-mini", {"enable_thinking": False})
FALLBACK = Endpoint("fallback", "https://fallback.test/v1", "key-b", "fast-model")
PRIMARY_URL = "https://asi.test/v1/chat/completions"
FALLBACK_URL = "https://fallback.test/v1/chat/completions"
SCHEMA = {"type": "object", "properties": {"ok": {"type": "boolean"}}, "required": ["ok"], "additionalProperties": False}


def sse(text: str, first_delay: float = 0.0):
	async def body():
		await asyncio.sleep(first_delay)
		for start in range(0, len(text), 5):
			chunk = {"id": "c", "object": "chat.completion.chunk", "created": 0, "model": "m", "choices": [{"index": 0, "delta": {"content": text[start : start + 5]}, "finish_reason": None}]}
			yield f"data: {json.dumps(chunk)}\n\n".encode()
		yield b"data: [DONE]\n\n"

	return httpx.Response(200, headers={"content-type": "text/event-stream"}, content=body())


def parse_ok(text: str) -> dict:
	value = json.loads(text)
	if value != {"ok": True}:
		raise InvalidOutput("not ok", retryable=True)
	return value


@pytest.fixture
async def llm():
	client = LLM(PRIMARY, FALLBACK, first_token_timeout=0.3)
	yield client
	await client.aclose()


async def complete(llm: LLM, parse=parse_ok):
	return await llm.complete([{"role": "user", "content": "hi"}], "Ok", SCHEMA, 100, parse)


@respx.mock
async def test_primary_answer_is_used_and_request_is_strict_streaming(llm):
	primary = respx.post(PRIMARY_URL).mock(return_value=sse('{"ok": true}'))
	fallback = respx.post(FALLBACK_URL).mock(return_value=sse('{"ok": true}'))
	result = await complete(llm)
	assert (result.value, result.provider, result.model) == ({"ok": True}, "asi-one", "asi1-mini")
	assert result.duration_ms >= 0
	body = json.loads(primary.calls.last.request.content)
	assert body["stream"] is True
	assert body["enable_thinking"] is False
	assert body["response_format"] == {"type": "json_schema", "json_schema": {"name": "Ok", "strict": True, "schema": SCHEMA}}
	assert primary.calls.last.request.headers["authorization"] == "Bearer key-a"
	assert not fallback.called


@respx.mock
async def test_slow_first_token_switches_to_fallback(llm):
	respx.post(PRIMARY_URL).mock(return_value=sse('{"ok": true}', first_delay=1.0))
	fallback = respx.post(FALLBACK_URL).mock(return_value=sse('{"ok": true}'))
	result = await complete(llm)
	assert (result.provider, result.model) == ("fallback", "fast-model")
	assert "enable_thinking" not in json.loads(fallback.calls.last.request.content)


@respx.mock
async def test_no_response_headers_in_time_switches_to_fallback(llm):
	async def stall(request):
		await asyncio.sleep(1.0)
		return sse('{"ok": true}')

	respx.post(PRIMARY_URL).mock(side_effect=stall)
	respx.post(FALLBACK_URL).mock(return_value=sse('{"ok": true}'))
	assert (await complete(llm)).provider == "fallback"


@respx.mock
async def test_bad_json_switches_to_fallback(llm):
	respx.post(PRIMARY_URL).mock(return_value=sse('{"ok": tru'))
	respx.post(FALLBACK_URL).mock(return_value=sse('{"ok": true}'))
	assert (await complete(llm)).provider == "fallback"


@respx.mock
async def test_both_endpoints_down_is_llm_unavailable(llm):
	respx.post(PRIMARY_URL).mock(return_value=httpx.Response(503))
	respx.post(FALLBACK_URL).mock(side_effect=httpx.ConnectError("down"))
	with pytest.raises(LLMError) as raised:
		await complete(llm)
	assert (raised.value.code, raised.value.provider, raised.value.model) == ("llm_unavailable", "fallback", "fast-model")


@respx.mock
async def test_both_endpoints_invalid_is_llm_invalid_output(llm):
	respx.post(PRIMARY_URL).mock(return_value=sse("[]"))
	respx.post(FALLBACK_URL).mock(return_value=sse("nope"))
	with pytest.raises(LLMError) as raised:
		await complete(llm)
	assert raised.value.code == "llm_invalid_output"


@respx.mock
async def test_non_retryable_validation_failure_stops_without_fallback(llm):
	respx.post(PRIMARY_URL).mock(return_value=sse('{"ok": true}'))
	fallback = respx.post(FALLBACK_URL).mock(return_value=sse('{"ok": true}'))

	def reject(text: str):
		raise InvalidOutput("map needs 5 to 10 nodes, got 2")

	with pytest.raises(LLMError) as raised:
		await complete(llm, reject)
	assert (raised.value.code, raised.value.provider) == ("llm_invalid_output", "asi-one")
	assert not fallback.called


@respx.mock
async def test_without_a_fallback_the_primary_failure_is_final():
	respx.post(PRIMARY_URL).mock(return_value=httpx.Response(429))
	only = LLM(PRIMARY, None, first_token_timeout=0.3)
	with pytest.raises(LLMError) as raised:
		await complete(only)
	await only.aclose()
	assert (raised.value.code, raised.value.provider) == ("llm_unavailable", "asi-one")


def test_endpoints_come_from_the_environment(monkeypatch):
	for name in ("ASI_ONE_API_KEY", "ASI_ONE_BASE_URL", "ASI_ONE_MODEL", "FALLBACK_BASE_URL", "FALLBACK_API_KEY", "FALLBACK_MODEL"):
		monkeypatch.delenv(name, raising=False)
	with pytest.raises(RuntimeError, match="ASI_ONE_API_KEY"):
		endpoints_from_env()
	monkeypatch.setenv("ASI_ONE_API_KEY", "k")
	monkeypatch.setenv("FALLBACK_BASE_URL", "https://fallback.test/v1")
	primary, fallback = endpoints_from_env()
	assert (primary.base_url, primary.model, primary.extra_body, fallback) == ("https://api.asi1.ai/v1", "asi1-mini", {"enable_thinking": False}, None)
	monkeypatch.setenv("FALLBACK_API_KEY", "f")
	monkeypatch.setenv("FALLBACK_MODEL", "fast")
	monkeypatch.setenv("ASI_ONE_BASE_URL", "http://127.0.0.1:8799/v1")
	primary, fallback = endpoints_from_env()
	assert primary.base_url == "http://127.0.0.1:8799/v1"
	assert fallback == Endpoint("fallback", "https://fallback.test/v1", "f", "fast", stream_structured=False)
	assert primary.stream_structured and fallback.extra_body is None


def _walk(schema):
	yield schema
	for key, value in schema.items():
		if key in ("properties", "$defs"):
			for child in value.values():
				yield from _walk(child)
		elif isinstance(value, dict):
			yield from _walk(value)
		elif isinstance(value, list):
			for item in value:
				if isinstance(item, dict):
					yield from _walk(item)


def test_strict_schema_closes_every_object_and_requires_every_field():
	schema = strict_json_schema(ArchitectureMap)
	objects = [node for node in _walk(schema) if node.get("type") == "object"]
	assert len(objects) == 5
	for node in objects:
		assert node["additionalProperties"] is False
		assert node["required"] == list(node["properties"])
	assert not any({"title", "default"} & node.keys() for node in _walk(schema))
	assert set(schema["$defs"]) == {"FileRef", "GraphNode", "GraphEdge", "TourStep"}
	refs = {node["$ref"] for node in _walk(schema) if "$ref" in node}
	assert refs == {f"#/$defs/{name}" for name in ("FileRef", "GraphNode", "GraphEdge", "TourStep")}
	assert list(schema["$defs"]["GraphEdge"]["properties"]) == ["id", "from", "to", "kind", "label", "evidence"]
	assert schema["$defs"]["FileRef"]["properties"]["startLine"] == {"anyOf": [{"type": "integer"}, {"type": "null"}]}
	assert schema["$defs"]["TourStep"]["properties"]["index"] == {"enum": [1, 2, 3, 4, 5], "type": "integer"}


def test_strict_audit_schema_leaves_node_ids_to_the_coordinator():
	finding = strict_json_schema(AuditReport, exclude={"Finding": {"nodeIds"}})["$defs"]["Finding"]
	assert "nodeIds" not in finding["properties"]
	assert finding["required"] == ["id", "type", "category", "severity", "title", "detail", "evidence"]
	assert finding["properties"]["severity"] == {"anyOf": [{"enum": ["low", "medium", "high"], "type": "string"}, {"type": "null"}]}


def test_texts_schema_is_a_list_of_exactly_as_many_id_and_text_pairs():
	"""A list, not an object keyed by field: ASI:One's strict mode reorders object keys, a list keeps its order."""
	entry = {"type": "object", "properties": {"id": {"type": "string"}, "text": {"type": "string"}}, "required": ["id", "text"], "additionalProperties": False}
	assert texts_schema(13) == {
		"type": "object",
		"properties": {"texts": {"type": "array", "items": entry, "minItems": 13, "maxItems": 13}},
		"required": ["texts"],
		"additionalProperties": False,
	}


def test_strict_schema_leaves_the_cached_model_schema_untouched():
	before = json.dumps(ArchitectureMap.schema(), sort_keys=True)
	strict_json_schema(ArchitectureMap)
	strict_json_schema(ArchitectureMap)
	assert json.dumps(ArchitectureMap.schema(), sort_keys=True) == before
	assert "definitions" in ArchitectureMap.schema()


def broken_sse(error: Exception, frames_before: list[str] | None = None) -> httpx.Response:
	async def body():
		for frame in frames_before or []:
			yield f"data: {frame}\n\n".encode()
		raise error

	return httpx.Response(200, headers={"content-type": "text/event-stream"}, content=body())


def raw_sse(*frames: str) -> httpx.Response:
	return httpx.Response(200, headers={"content-type": "text/event-stream"}, content="".join(f"data: {frame}\n\n" for frame in frames).encode())


FIRST_CHUNK = json.dumps({"id": "c", "object": "chat.completion.chunk", "created": 0, "model": "m", "choices": [{"index": 0, "delta": {"content": '{"ok"'}, "finish_reason": None}]})
BROKEN_STREAMS = {
	"remote protocol error after first token": lambda: broken_sse(httpx.RemoteProtocolError("peer closed connection"), [FIRST_CHUNK]),
	"read timeout after first token": lambda: broken_sse(httpx.ReadTimeout("read timed out"), [FIRST_CHUNK]),
	"read error before first token": lambda: broken_sse(httpx.ReadError("connection reset")),
	"truncated json frame": lambda: raw_sse('{"id": "c", "choices": [{"delta": {"content": "{\\"ok'),
	"array frame": lambda: raw_sse("[1, 2, 3]"),
	"string frame": lambda: raw_sse('"just text"'),
	"choices is not a list": lambda: raw_sse(json.dumps({"id": "c", "object": "chat.completion.chunk", "created": 0, "model": "m", "choices": "oops"})),
}


@pytest.mark.parametrize("make_response", BROKEN_STREAMS.values(), ids=BROKEN_STREAMS.keys())
@respx.mock
async def test_broken_primary_stream_switches_to_fallback(llm, make_response):
	respx.post(PRIMARY_URL).mock(return_value=make_response())
	respx.post(FALLBACK_URL).mock(return_value=sse('{"ok": true}'))
	result = await complete(llm)
	assert (result.value, result.provider) == ({"ok": True}, "fallback")


@pytest.mark.parametrize("make_response", BROKEN_STREAMS.values(), ids=BROKEN_STREAMS.keys())
@respx.mock
async def test_broken_streams_on_both_endpoints_are_llm_unavailable(llm, make_response):
	respx.post(PRIMARY_URL).mock(return_value=make_response())
	respx.post(FALLBACK_URL).mock(return_value=make_response())
	with pytest.raises(LLMError) as raised:
		await complete(llm)
	assert (raised.value.code, raised.value.provider) == ("llm_unavailable", "fallback")


@respx.mock
async def test_switching_to_fallback_is_logged_without_keys_or_the_prompt(llm, caplog):
	error = {"error": {"message": "Incorrect API key provided: key-a. Also seen: sk-live-abcdef123456", "type": "invalid_request_error"}}
	respx.post(PRIMARY_URL).mock(return_value=httpx.Response(400, json=error))
	respx.post(FALLBACK_URL).mock(return_value=sse('{"ok": true}'))
	with caplog.at_level(logging.WARNING, logger="repocrew.llm"):
		result = await llm.complete([{"role": "user", "content": "SECRET PROMPT TEXT"}], "Ok", SCHEMA, 50, parse_ok)
	assert result.provider == "fallback"
	(record,) = [r for r in caplog.records if r.name == "repocrew.llm"]
	message = record.getMessage()
	assert record.levelno == logging.WARNING
	assert "asi-one model asi1-mini failed" in message and "400" in message and "switching to fallback model fast-model" in message
	for secret in ("key-a", "key-b", "sk-live-abcdef123456", "SECRET PROMPT TEXT"):
		assert secret not in message


@respx.mock
async def test_the_last_endpoint_failing_logs_no_switch(caplog):
	only = LLM(PRIMARY, None, first_token_timeout=0.3)
	respx.post(PRIMARY_URL).mock(return_value=httpx.Response(500))
	with caplog.at_level(logging.WARNING, logger="repocrew.llm"), pytest.raises(LLMError):
		await only.complete([{"role": "user", "content": "x"}], "Ok", SCHEMA, 50, parse_ok)
	await only.aclose()
	assert not [r for r in caplog.records if r.name == "repocrew.llm"]


@respx.mock
async def test_stream_text_hands_over_every_piece_in_order_without_a_json_schema(llm):
	primary = respx.post(PRIMARY_URL).mock(return_value=sse("Requests enter through `src/flask/app.py`."))
	pieces: list[str] = []
	result = await llm.stream_text([{"role": "user", "content": "q"}], 300, pieces.append)
	assert "".join(pieces) == result.value == "Requests enter through `src/flask/app.py`." and len(pieces) > 3
	assert (result.provider, result.model) == ("asi-one", "asi1-mini")
	body = json.loads(primary.calls.last.request.content)
	assert "response_format" not in body and body["stream"] is True and body["enable_thinking"] is False


@respx.mock
async def test_stream_text_switches_only_before_the_first_piece(llm):
	respx.post(PRIMARY_URL).mock(return_value=sse("late", first_delay=1.0))
	respx.post(FALLBACK_URL).mock(return_value=sse("from the fallback"))
	pieces: list[str] = []
	result = await llm.stream_text([{"role": "user", "content": "q"}], 300, pieces.append)
	assert (result.provider, "".join(pieces)) == ("fallback", "from the fallback")


@respx.mock
async def test_stream_text_that_breaks_midway_ends_with_an_error_instead_of_restarting(llm):
	async def broken():
		chunk = {"id": "c", "object": "chat.completion.chunk", "created": 0, "model": "m", "choices": [{"index": 0, "delta": {"content": "half an "}, "finish_reason": None}]}
		yield f"data: {json.dumps(chunk)}\n\n".encode()
		raise httpx.ReadError("connection reset")

	respx.post(PRIMARY_URL).mock(return_value=httpx.Response(200, headers={"content-type": "text/event-stream"}, content=broken()))
	fallback = respx.post(FALLBACK_URL).mock(return_value=sse("never used"))
	pieces: list[str] = []
	with pytest.raises(LLMError) as raised:
		await llm.stream_text([{"role": "user", "content": "q"}], 300, pieces.append)
	assert raised.value.code == "llm_unavailable" and pieces == ["half an "] and not fallback.called


WORKERS_AI = Endpoint("fallback", "https://fallback.test/v1", "key-b", "@cf/meta/llama-3.3-70b-instruct-fp8-fast", stream_structured=False)


def whole(text: str | None) -> httpx.Response:
	return httpx.Response(200, json={"id": "c", "object": "chat.completion", "created": 0, "model": "m", "choices": [{"index": 0, "message": {"role": "assistant", "content": text}, "finish_reason": "stop"}]})


@pytest.fixture
async def workers_ai():
	client = LLM(PRIMARY, WORKERS_AI, first_token_timeout=0.3)
	yield client
	await client.aclose()


@respx.mock
async def test_a_fallback_that_cannot_stream_json_answers_structured_calls_in_one_piece(workers_ai, caplog):
	"""G-A: Workers AI corrupts streamed json_schema output, so the fallback asks without streaming, and without enable_thinking."""
	respx.post(PRIMARY_URL).mock(return_value=httpx.Response(401, json={"error": {"message": "failed to authenticate user"}}))
	fallback = respx.post(FALLBACK_URL).mock(return_value=whole('{"ok": true}'))
	with caplog.at_level(logging.WARNING, logger="repocrew.llm"):
		result = await complete(workers_ai)
	assert (result.value, result.provider) == ({"ok": True}, "fallback")
	body = json.loads(fallback.calls.last.request.content)
	assert body["stream"] is False and "enable_thinking" not in body
	assert body["response_format"] == {"type": "json_schema", "json_schema": {"name": "Ok", "strict": True, "schema": SCHEMA}}
	assert "switching to fallback" in caplog.text and "key-a" not in caplog.text and "key-b" not in caplog.text


@respx.mock
@pytest.mark.parametrize("reply", [httpx.Response(500, json={"error": "busy"}), whole(""), whole(None), httpx.Response(200, json={"choices": []})])
async def test_a_failed_or_empty_one_piece_answer_is_unavailable(workers_ai, reply):
	respx.post(PRIMARY_URL).mock(return_value=httpx.Response(503))
	respx.post(FALLBACK_URL).mock(return_value=reply)
	with pytest.raises(LLMError) as failed:
		await complete(workers_ai)
	assert (failed.value.code, failed.value.provider) == ("llm_unavailable", "fallback")


@respx.mock
async def test_plain_text_answers_still_stream_from_that_fallback(workers_ai):
	respx.post(PRIMARY_URL).mock(return_value=httpx.Response(503))
	fallback = respx.post(FALLBACK_URL).mock(return_value=sse("Hello from the fallback."))
	pieces: list[str] = []
	result = await workers_ai.stream_text([{"role": "user", "content": "hi"}], 50, pieces.append)
	assert (result.value, result.provider) == ("Hello from the fallback.", "fallback") and len(pieces) > 1
	assert json.loads(fallback.calls.last.request.content)["stream"] is True


def test_the_first_token_wait_fits_real_asi_one_prompts():
	from repocrew.llm import FIRST_TOKEN_TIMEOUT_SEC

	# G-A measured up to 7.4 s to the first token on a real 21k-token snapshot prompt.
	assert FIRST_TOKEN_TIMEOUT_SEC >= 7.4 * 1.25
