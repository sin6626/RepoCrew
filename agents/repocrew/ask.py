"""Follow-up questions about a mapped repository (PRD V2-01).

Specialist side: `AskDesk` streams the LLM answer into a per-run buffer. Coordinator side: `AskService` checks and admits
the question, then pulls the buffer with an `after` cursor over the usual sync messages and turns each increment into a
`message` event. Both sides finish the text with `finalize_answer` (V1, V2, no URLs), the Coordinator again on its own.
"""

import asyncio
import logging
import re
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Protocol

from uagents import Model

from repocrew import prompts
from repocrew.cache import Cache
from repocrew.github import parse_repo
from repocrew.lang import stage_line
from repocrew.limits import CONCURRENCY_RETRY_AFTER_SEC, Limits
from repocrew.llm import Completion, LLMError
from repocrew.models import (
	Analysis,
	AskAnswer,
	AskApiRequest,
	AskChunk,
	AskRequest,
	AskTurn,
	ErrorCode,
	Excerpt,
	FileRef,
	GraphNode,
	JobResponse,
	Lang,
	Provider,
	RepoRef,
	RepoSnapshot,
	StageName,
)
from repocrew.validate import LINK_LABEL_MAX, LINK_TARGET_MAX, MARKDOWN_LINK, URL_CHARS, URL_START, sanitize_text, strip_links

if TYPE_CHECKING:
	from repocrew.coordinator import RunLog, RunRegistry

QUESTION_MAX_CHARS = 500
HISTORY_TURNS = 6
HISTORY_QUESTION_CHARS = 500
HISTORY_ANSWER_CHARS = 1500
SCOUT_EXTRA_FILES = 5
ASK_MAX_TOKENS = 900
ASK_LLM_CALLS = 1
PULL_WAIT_SEC = 1.0
PULL_TIMEOUT_SEC = 8.0
ANSWER_TIMEOUT_SEC = 45.0
SESSION_TTL_SEC = 300.0
LOGGER = logging.getLogger("repocrew.ask")

_SHA = re.compile(r"[0-9a-f]{40}")
_URL_PREFIXES = ("https://", "http://", "www.")
# Text from here to the end may still become a URL, or a Markdown link, so the stream holds it back.
_OPEN_URL = re.compile(rf"{URL_START}{URL_CHARS}*\Z", re.IGNORECASE)
_OPEN_LINK = re.compile(rf"!?\[[^\]\n]{{0,{LINK_LABEL_MAX}}}(?:\](?:\([^)\n]{{0,{LINK_TARGET_MAX}}})?)?\Z")
_URL_WRAPPERS = "`(<"
_CODE_SPAN = re.compile(r"`([^`\n]+)`")
_REF = re.compile(r"(?P<path>[^\s`:#]+?)(?:(?::|#L)(?P<start>\d+)(?:-L?(?P<end>\d+))?)?")

Request = Callable[[StageName, Model, type[Model]], Awaitable[Model]]


class TextLLM(Protocol):
	async def stream_text(self, messages: list[dict], max_tokens: int, on_delta: Callable[[str], None]) -> Completion[str]: ...


ReadMore = Callable[[RepoSnapshot, Analysis, GraphNode], Awaitable[list[Excerpt]]]


def ask_context(cache: Cache, repo: RepoRef, sha: str, lang: Lang) -> tuple[RepoSnapshot, Analysis] | None:
	"""The cached material a question is answered from: this commit's snapshot and its analysis in `lang` or its base language."""
	snapshot = cache.get_snapshot(repo, sha)
	analysis = cache.get_analysis(repo, sha, lang)
	if analysis is None and (base := cache.get_structure(repo, sha)):
		analysis = cache.get_analysis(repo, sha, base)
	return (snapshot, analysis) if snapshot is not None and analysis is not None else None


def find_node(analysis: Analysis, node_id: str | None) -> GraphNode | None:
	return next((node for node in analysis.map.nodes if node.id == node_id), None)


def trim_history(history: list[AskTurn]) -> list[AskTurn]:
	"""The last 6 turns, each cut to size, so a long tab session cannot grow the message past the 256 KB envelope."""
	return [AskTurn(q=turn.q[:HISTORY_QUESTION_CHARS], a=turn.a[:HISTORY_ANSWER_CHARS]) for turn in history[-HISTORY_TURNS:]]


def strip_urls(text: str) -> str:
	return strip_links(text)


def finalize_answer(text: str, snapshot: RepoSnapshot, extra: list[Excerpt]) -> tuple[str, list[FileRef]]:
	"""V7 and V8 on the text (no URL, no code block), then V1 and V2 on every backticked path reference.

	A reference to a path outside CITABLE PATHS is not a citation. A line range outside every excerpt of that path loses
	its line numbers, in the text as well, so the text never shows a range the citations do not back.
	"""
	citable = set(snapshot.citablePaths)
	windows: dict[str, list[tuple[int, int]]] = {}
	for excerpt in [*snapshot.excerpts, *extra]:
		windows.setdefault(excerpt.path, []).append((excerpt.startLine, excerpt.endLine))
	citations: list[FileRef] = []

	def cite(match: re.Match) -> str:
		ref = _REF.fullmatch(match.group(1).strip())
		if not ref or ref["path"] not in citable:
			return match.group(0)
		path, start, end = ref["path"], ref["start"], ref["end"]
		lines = (int(start), int(end or start)) if start else None
		if lines and not (1 <= lines[0] <= lines[1] and any(low <= lines[0] and lines[1] <= high for low, high in windows.get(path, []))):
			lines = None
		cited = FileRef(path=path, startLine=lines[0] if lines else None, endLine=lines[1] if lines else None)
		if cited not in citations:
			citations.append(cited)
		return f"`{path}:{lines[0]}-{lines[1]}`" if lines else f"`{path}`"

	text = sanitize_text(strip_urls(text))
	return _CODE_SPAN.sub(cite, text), citations


class StreamCleaner:
	"""Streams the answer through `strip_links` one safe prefix at a time.

	Text is held back from the first spot that could still change once more text arrives: an unfinished URL (with the
	backtick, parenthesis or angle bracket in front of it), a Markdown link that has not closed yet on this line, or a
	tail that may become `http://`, `https://` or `www.`. Everything before that spot cleans the same way whatever comes
	next, so the cleaned stream only grows and adds up to `strip_links(full text)`: no bare scheme leaks, no word is lost.
	"""

	def __init__(self) -> None:
		self.raw = ""
		self.sent = ""

	def feed(self, delta: str) -> str:
		self.raw += delta
		return self._emit(self.raw[: self._safe_end()])

	def flush(self) -> str:
		return self._emit(self.raw)

	def _safe_end(self) -> int:
		raw, end = self.raw, len(self.raw)
		line = raw.rfind("\n") + 1
		for bracket in re.finditer(r"!?\[", raw[line:]):
			if _OPEN_LINK.match(raw, line + bracket.start()):
				end = line + bracket.start()
				break
		# A closed Markdown link is settled whatever follows, so the URL rules below must not look inside it.
		masked = MARKDOWN_LINK.sub(lambda link: "\0" * len(link.group(0)), raw)
		if url := _OPEN_URL.search(masked):
			end = min(end, url.start() - 1 if url.start() and raw[url.start() - 1] in _URL_WRAPPERS else url.start())
		# A wrapper may open a URL next and `!` may open an image link; a backtick right after a URL closes it instead.
		if raw and raw[-1] in f"{_URL_WRAPPERS}!" and not (raw[-1] == "`" and _OPEN_URL.search(masked[:-1])):
			end = min(end, len(raw) - 1)
		tail = masked[-8:].lower()
		for size in range(len(tail), 0, -1):
			if any(prefix.startswith(tail[-size:]) and prefix != tail[-size:] for prefix in _URL_PREFIXES):
				start = len(raw) - size
				end = min(end, start - 1 if start and raw[start - 1] in _URL_WRAPPERS else start)
				break
		return end

	def _emit(self, prefix: str) -> str:
		clean = strip_links(prefix)
		if not clean.startswith(self.sent):
			return ""  # never retract what the browser already shows; the final answer is rebuilt from the full text
		fresh, self.sent = clean[len(self.sent) :], clean
		return fresh


@dataclass
class _Session:
	started: float
	pieces: list[str] = field(default_factory=list)
	done: bool = False
	error: ErrorCode | None = None
	citations: list[FileRef] = field(default_factory=list)
	excerpts: list[Excerpt] = field(default_factory=list)
	model: str | None = None
	provider: Provider | None = None
	changed: asyncio.Event = field(default_factory=asyncio.Event)
	task: asyncio.Task | None = None


class AskDesk:
	"""One specialist's follow-up desk. The first pull of a run starts the answer; every pull returns what came after `after`."""

	def __init__(self, stage: StageName, cache: Cache, llm: TextLLM | None, read_more: ReadMore | None = None, clock: Callable[[], float] = time.monotonic, wait_sec: float = PULL_WAIT_SEC):
		self.stage = stage
		self.cache = cache
		self.llm = llm
		self.read_more = read_more
		self.clock = clock
		self.wait_sec = wait_sec
		self.sessions: dict[str, _Session] = {}

	async def handle(self, request: AskRequest) -> AskChunk:
		self._prune()
		session = self.sessions.get(request.runId)
		if session is None:
			session = self.sessions[request.runId] = _Session(started=self.clock())
			session.task = asyncio.create_task(self._answer(session, request))
		if len(session.pieces) - 1 <= request.after and not session.done:
			session.changed.clear()
			try:
				await asyncio.wait_for(session.changed.wait(), self.wait_sec)
			except TimeoutError:
				pass
		done = session.done
		final = {"citations": session.citations, "excerpts": session.excerpts, "error": session.error} if done else {}
		text = "".join(session.pieces[request.after + 1 :])
		return AskChunk(runId=request.runId, seq=len(session.pieces) - 1, text=text, done=done, model=session.model, provider=session.provider, **final)

	def _push(self, session: _Session, text: str) -> None:
		session.pieces.append(text)
		session.changed.set()

	async def _answer(self, session: _Session, request: AskRequest) -> None:
		try:
			context = ask_context(self.cache, request.repo, request.sha, request.lang)
			node = find_node(context[1], request.nodeId) if context else None
			if context is None or (request.nodeId is not None and node is None):
				session.error = "invalid_input"
				return
			if self.llm is None:
				session.error = "llm_unavailable"
				return
			snapshot, analysis = context
			extra = await self.read_more(snapshot, analysis, node) if self.read_more and node else []
			cleaner = StreamCleaner()

			def on_delta(delta: str) -> None:
				if fresh := cleaner.feed(delta):
					self._push(session, fresh)

			messages = prompts.ask_messages(self.stage, snapshot, analysis, node, request.question, request.history, extra, request.lang)
			completion = await self.llm.stream_text(messages, ASK_MAX_TOKENS, on_delta)
			if tail := cleaner.flush():
				self._push(session, tail)
			session.citations = finalize_answer(completion.value, snapshot, extra)[1]
			session.excerpts, session.model, session.provider = extra, completion.model, completion.provider
		except LLMError as error:
			session.error, session.model, session.provider = error.code, error.model, error.provider
		except Exception:
			LOGGER.exception("follow-up %s crashed", request.runId)
			session.error = "llm_unavailable"
		finally:
			session.done = True
			session.changed.set()

	def _prune(self) -> None:
		now = self.clock()
		for run_id in [run_id for run_id, session in self.sessions.items() if session.done and now - session.started > SESSION_TTL_SEC]:
			del self.sessions[run_id]


class AskService:
	"""Coordinator side of `POST /bridge/ask`: checks, admits, then streams one specialist's answer into a run log."""

	def __init__(self, cache: Cache, registry: "RunRegistry", limits: Limits, request: Request):
		self.cache = cache
		self.registry = registry
		self.limits = limits
		self.request = request
		self.tasks: set[asyncio.Task] = set()

	async def ask(self, api: AskApiRequest, client: str) -> JobResponse:
		repo = parse_repo(api.repo)
		question = api.question.strip()
		if repo is None or not _SHA.fullmatch(api.sha) or not 1 <= len(question) <= QUESTION_MAX_CHARS:
			return JobResponse(error="invalid_input")
		# B1 holds here too: only a commit this Coordinator has cached can be asked about, never a visitor's sha.
		context = ask_context(self.cache, repo, api.sha, api.lang)
		if context is None or (api.nodeId is not None and find_node(context[1], api.nodeId) is None):
			return JobResponse(error="invalid_input")
		if self.registry.full():
			return JobResponse(error="client_rate_limited", retryAfterSec=CONCURRENCY_RETRY_AFTER_SEC)
		if retry_after := self.limits.admit_question(client, ASK_LLM_CALLS):
			return JobResponse(error="client_rate_limited", retryAfterSec=retry_after)
		log = self.registry.create()
		message = AskRequest(runId=log.run_id, repo=repo, sha=api.sha, lang=api.lang, agent=api.agent, nodeId=api.nodeId, question=question, history=trim_history(api.history))
		task = asyncio.get_running_loop().create_task(self._run(log, message, context[0]))
		self.tasks.add(task)
		task.add_done_callback(self.tasks.discard)
		return JobResponse(runId=log.run_id)

	async def _run(self, log: "RunLog", message: AskRequest, snapshot: RepoSnapshot) -> None:
		agent, title = message.agent, message.agent.capitalize()
		try:
			log.emit("run", "started")
			log.emit(agent, "started", line=stage_line("ask_started", message.lang, agent=title))
			parts: list[str] = []
			after = -1
			deadline = time.monotonic() + ANSWER_TIMEOUT_SEC
			while True:
				remaining = deadline - time.monotonic()
				if remaining <= 0:
					raise TimeoutError
				chunk = await asyncio.wait_for(self.request(agent, message.copy(update={"after": after}), AskChunk), min(PULL_TIMEOUT_SEC, remaining))
				if fresh := strip_urls(chunk.text):
					parts.append(fresh)
					log.emit(agent, "message", line=fresh, model=chunk.model)
				after = max(after, chunk.seq)
				if chunk.done:
					break
			if chunk.error:
				log.emit(agent, "failed", error=chunk.error, model=chunk.model)
				log.emit("run", "failed", runStatus="failed", error=chunk.error)
				return
			# The specialist checked its citations; the Coordinator checks the text it actually streamed, on its own.
			citable = set(snapshot.citablePaths)
			extra = [excerpt for excerpt in chunk.excerpts if excerpt.path in citable][:SCOUT_EXTRA_FILES]
			text, citations = finalize_answer("".join(parts), snapshot, extra)
			answer = AskAnswer(agent=agent, nodeId=message.nodeId, text=text, citations=citations, excerpts=extra, model=chunk.model, provider=chunk.provider)
			log.emit(agent, "done", model=chunk.model)
			log.emit("run", "done", runStatus="done", answer=answer)
		except TimeoutError:
			log.emit(agent, "timeout", error="agent_timeout", line=stage_line("timeout", message.lang, agent=title, seconds=f"{ANSWER_TIMEOUT_SEC:g}"))
			log.emit("run", "failed", runStatus="failed", error="agent_timeout")
		except Exception:
			LOGGER.exception("follow-up %s crashed", log.run_id)
			if not log.done:
				log.emit("run", "failed", runStatus="failed", error="agent_timeout")
		finally:
			self.limits.release_question()
