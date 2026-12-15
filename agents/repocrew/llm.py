import asyncio
import contextlib
import copy
import json
import logging
import os
import re
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Generic, TypeVar

import httpx
import openai
from openai import AsyncOpenAI
from pydantic.v1 import ValidationError

from repocrew.models import Contract, ErrorCode, Provider
from repocrew.validate import InvalidOutput

LOGGER = logging.getLogger("repocrew.llm")
# Provider error bodies sometimes echo part of the key, e.g. "Incorrect API key provided: sk-...abcd".
_KEY_LIKE = re.compile(r"\b(?:sk|key|gsk|csk)[-_][A-Za-z0-9*._-]{4,}")

Parsed = TypeVar("Parsed")

# G-A, measured on api.asi1.ai with asi1-mini: real snapshot prompts (about 21k tokens) took 1.8 to 7.4 s to the first
# token, so the original 3 s switched every larger repository to the fallback.
FIRST_TOKEN_TIMEOUT_SEC = 10.0
# A fallback that answers structured calls in one piece gets this long for the whole answer.
STRUCTURED_TIMEOUT_SEC = 60.0
ASI_ONE_DEFAULT_BASE_URL = "https://api.asi1.ai/v1"
ASI_ONE_DEFAULT_MODEL = "asi1-mini"


@dataclass(frozen=True)
class Endpoint:
	provider: Provider
	base_url: str
	api_key: str
	model: str
	extra_body: dict | None = None
	# Cloudflare Workers AI corrupts streamed json_schema output (G-A), so the fallback answers structured calls in one
	# piece. Plain-text follow-up answers still stream from every endpoint.
	stream_structured: bool = True


@dataclass(frozen=True)
class Completion(Generic[Parsed]):
	value: Parsed
	provider: Provider
	model: str
	duration_ms: int


class LLMError(Exception):
	def __init__(self, code: ErrorCode, provider: Provider, model: str, duration_ms: int, reason: str):
		super().__init__(f"{code} after {provider} {model}: {reason}")
		self.code = code
		self.provider = provider
		self.model = model
		self.duration_ms = duration_ms


class _Unavailable(Exception):
	pass


def endpoints_from_env() -> tuple[Endpoint, Endpoint | None]:
	api_key = os.environ.get("ASI_ONE_API_KEY", "").strip()
	if not api_key:
		raise RuntimeError("ASI_ONE_API_KEY is required for Architect and Auditor")
	primary = Endpoint(
		provider="asi-one",
		base_url=os.environ.get("ASI_ONE_BASE_URL", "").strip() or ASI_ONE_DEFAULT_BASE_URL,
		api_key=api_key,
		model=os.environ.get("ASI_ONE_MODEL", "").strip() or ASI_ONE_DEFAULT_MODEL,
		extra_body={"enable_thinking": False},
	)
	fallback_values = [os.environ.get(f"FALLBACK_{name}", "").strip() for name in ("BASE_URL", "API_KEY", "MODEL")]
	fallback = Endpoint("fallback", *fallback_values, stream_structured=False) if all(fallback_values) else None
	return primary, fallback


class LLM:
	def __init__(self, primary: Endpoint, fallback: Endpoint | None, first_token_timeout: float = FIRST_TOKEN_TIMEOUT_SEC):
		self.endpoints = [primary, *([fallback] if fallback else [])]
		self.first_token_timeout = first_token_timeout
		self.clients = {
			endpoint.provider: AsyncOpenAI(
				base_url=endpoint.base_url,
				api_key=endpoint.api_key,
				max_retries=0,
				timeout=httpx.Timeout(30.0, connect=4.0),
			)
			for endpoint in self.endpoints
		}

	async def aclose(self) -> None:
		for client in self.clients.values():
			await client.close()

	async def complete(
		self,
		messages: list[dict],
		schema_name: str,
		schema: dict,
		max_tokens: int,
		parse: Callable[[str], Parsed],
	) -> Completion[Parsed]:
		started = time.monotonic()
		code: ErrorCode = "llm_unavailable"
		reason = ""
		for endpoint in self.endpoints:
			try:
				text = await self._stream(endpoint, messages, schema_name, schema, max_tokens)
			except _Unavailable as error:
				code, reason = "llm_unavailable", str(error)
				self._log_switch(endpoint, code, reason)
				continue
			try:
				value = parse(text)
			except InvalidOutput as error:
				code, reason = "llm_invalid_output", str(error)
				if error.retryable:
					self._log_switch(endpoint, code, reason)
					continue
				break
			except (json.JSONDecodeError, ValidationError) as error:
				code, reason = "llm_invalid_output", f"{type(error).__name__}: {str(error)[:200]}"
				self._log_switch(endpoint, code, reason)
				continue
			return Completion(value, endpoint.provider, endpoint.model, _elapsed_ms(started))
		raise LLMError(code, endpoint.provider, endpoint.model, _elapsed_ms(started), reason)

	async def stream_text(self, messages: list[dict], max_tokens: int, on_delta: Callable[[str], None]) -> Completion[str]:
		"""Plain-text streaming for follow-up answers. The endpoint can only change before the first delta: text already
		on screen cannot be taken back, so a failure after that ends the answer instead of restarting it elsewhere."""
		started = time.monotonic()
		reason = ""
		for endpoint in self.endpoints:
			delivered = False

			def deliver(text: str) -> None:
				nonlocal delivered
				delivered = True
				on_delta(text)

			try:
				text = await self._stream(endpoint, messages, None, None, max_tokens, deliver)
			except _Unavailable as error:
				reason = str(error)
				if delivered:
					raise LLMError("llm_unavailable", endpoint.provider, endpoint.model, _elapsed_ms(started), reason) from error
				self._log_switch(endpoint, "llm_unavailable", reason)
				continue
			return Completion(text, endpoint.provider, endpoint.model, _elapsed_ms(started))
		raise LLMError("llm_unavailable", endpoint.provider, endpoint.model, _elapsed_ms(started), reason)

	def _log_switch(self, failed: Endpoint, code: ErrorCode, reason: str) -> None:
		"""A silent switch would hide a broken primary behind a healthy Fallback (every StageRecord just says "fallback")."""
		following = self.endpoints[self.endpoints.index(failed) + 1 :]
		if not following:
			return
		for endpoint in self.endpoints:
			reason = reason.replace(endpoint.api_key, "[redacted]")
		reason = _KEY_LIKE.sub("[redacted]", reason)
		LOGGER.warning("%s model %s failed (%s: %s); switching to %s model %s", failed.provider, failed.model, code, reason, following[0].provider, following[0].model)

	async def _stream(
		self,
		endpoint: Endpoint,
		messages: list[dict],
		schema_name: str | None,
		schema: dict | None,
		max_tokens: int,
		on_delta: Callable[[str], None] | None = None,
	) -> str:
		client = self.clients[endpoint.provider]
		deadline = time.monotonic() + self.first_token_timeout
		stream = None
		options: dict = {"model": endpoint.model, "messages": messages, "stream": True, "max_tokens": max_tokens, "extra_body": endpoint.extra_body}
		if schema is not None:
			options["response_format"] = {"type": "json_schema", "json_schema": {"name": schema_name, "strict": True, "schema": schema}}
			if not endpoint.stream_structured:
				return await self._whole(client, options)
		try:
			stream = await asyncio.wait_for(client.chat.completions.create(**options), timeout=self.first_token_timeout)
			chunks = stream.__aiter__()
			parts: list[str] = []
			while not parts:
				chunk = await asyncio.wait_for(chunks.__anext__(), timeout=max(deadline - time.monotonic(), 0.001))
				parts += _content(chunk)
			for part in parts if on_delta else ():
				on_delta(part)
			async for chunk in chunks:
				fresh = _content(chunk)
				parts += fresh
				for part in fresh if on_delta else ():
					on_delta(part)
			return "".join(parts)
		except TimeoutError as error:
			raise _Unavailable(f"no first token within {self.first_token_timeout:g}s") from error
		except StopAsyncIteration as error:
			raise _Unavailable("stream ended without content") from error
		except (openai.APIError, httpx.HTTPError, json.JSONDecodeError) as error:
			raise _Unavailable(f"{type(error).__name__}: {str(error)[:200]}") from error
		finally:
			if stream is not None:
				with contextlib.suppress(httpx.HTTPError):
					await stream.close()

	async def _whole(self, client: AsyncOpenAI, options: dict) -> str:
		"""One structured answer without streaming, for an endpoint that cannot stream JSON (`stream_structured=False`)."""
		try:
			# Per request: the client's 30 s read timeout is too short for a whole Workers AI map (about 35 s, G-A).
			response = await client.chat.completions.create(**{**options, "stream": False}, timeout=STRUCTURED_TIMEOUT_SEC)
		except (openai.APIError, httpx.HTTPError) as error:
			raise _Unavailable(f"{type(error).__name__}: {str(error)[:200]}") from error
		choices = getattr(response, "choices", None)
		content = getattr(getattr(choices[0], "message", None), "content", None) if isinstance(choices, list) and choices else None
		if not isinstance(content, str) or not content:
			raise _Unavailable("empty answer")
		return content


def _content(chunk) -> list[str]:
	choices = getattr(chunk, "choices", None)
	if not isinstance(choices, list) or not all(hasattr(choice, "delta") for choice in choices):
		raise _Unavailable("malformed stream chunk")
	contents = (getattr(choice.delta, "content", None) for choice in choices)
	return [content for content in contents if isinstance(content, str) and content]


def _elapsed_ms(started: float) -> int:
	return int((time.monotonic() - started) * 1000)


def strict_json_schema(model: type[Contract], exclude: dict[str, set[str]] | None = None) -> dict:
	exclude = exclude or {}
	classes = _model_classes(model)
	raw = copy.deepcopy(model.schema())
	definitions = raw.pop("definitions", {})

	def strict_object(name: str, schema: dict) -> dict:
		properties = {}
		for field in classes[name].__fields__.values():
			if field.alias in exclude.get(name, set()):
				continue
			prop = _strip_keywords(schema["properties"][field.alias])
			if field.allow_none:
				options = prop.pop("anyOf", None) or [prop]
				prop = {"anyOf": [*options, {"type": "null"}]}
			properties[field.alias] = prop
		return {"type": "object", "properties": properties, "required": list(properties), "additionalProperties": False}

	result = strict_object(model.__name__, raw)
	if definitions:
		result["$defs"] = {name: strict_object(name, schema) for name, schema in definitions.items()}
	return json.loads(json.dumps(result).replace('"#/definitions/', '"#/$defs/'))


def item_bounds(schema: dict, **bounds: tuple[int, int]) -> dict:
	"""Array lengths the model must keep. ASI:One's strict mode enforces them (G-A); validation still checks every count."""
	for name, (low, high) in bounds.items():
		schema["properties"][name] |= {"minItems": low, "maxItems": high}
	return schema


def texts_schema(count: int) -> dict:
	"""A list of `count` id and text pairs. ASI:One's strict mode writes the keys of an object in alphabetical order, but
	a list in the order of the input, and each translation then comes right after the id it belongs to."""
	entry = {"type": "object", "properties": {"id": {"type": "string"}, "text": {"type": "string"}}, "required": ["id", "text"], "additionalProperties": False}
	texts = {"type": "array", "items": entry, "minItems": count, "maxItems": count}
	return {"type": "object", "properties": {"texts": texts}, "required": ["texts"], "additionalProperties": False}


def _model_classes(model: type[Contract]) -> dict[str, type[Contract]]:
	found = {model.__name__: model}
	for field in model.__fields__.values():
		inner = field.type_
		if isinstance(inner, type) and issubclass(inner, Contract) and inner.__name__ not in found:
			found |= _model_classes(inner)
	return found


def _strip_keywords(schema: dict) -> dict:
	return {key: value for key, value in schema.items() if key not in ("title", "default")}
