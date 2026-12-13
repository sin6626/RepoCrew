"""ASI:One chat path (PRD J3, V1-07): find the repository, run the crew, answer with Markdown cards in the user's language."""

import logging
import os
import re
import time
from collections.abc import Awaitable, Callable
from datetime import datetime, timezone
from typing import TYPE_CHECKING
from uuid import uuid4

from uagents import Context, Protocol
from uagents_core.contrib.protocols.chat import ChatAcknowledgement, ChatMessage, TextContent, chat_protocol_spec

from repocrew.cache import repo_key
from repocrew.fetch_users_ping import track_shipmas_user
from repocrew.github import GithubError, Usage, parse_repo
from repocrew.lang import SITE_URL, detect_chat_lang, usage_text
from repocrew.limits import CHAT_CLIENT_PREFIX
from repocrew.models import Analysis, ErrorCode, Lang, RepoRef, RunRequest, StageEvent

if TYPE_CHECKING:
	from repocrew.coordinator import RunLog, Service

# PRD 5.5: soft line = 15 s target - delivery round trip - 1 s. Gate G-B measures the round trip; 13 s until then.
CHAT_SOFT_LINE_SEC = 13.0
# Stage timeouts end every run within about 22 s; this only bounds a run that never reports back.
CHAT_FINAL_WAIT_SEC = 120.0
MAX_CARD_NODES = 6
MAX_CARD_FINDINGS = 2
LOGGER = logging.getLogger("repocrew.chat")

Send = Callable[[str], Awaitable[None]]
Track = Callable[[str], None]

GITHUB_URL = re.compile(r"(?:https?://)?(?:www\.)?github\.com/[^\s<>()\[\]\"'`，。、！？「」『』（）]+", re.IGNORECASE)
BARE_REPO = re.compile(r"(?<![A-Za-z0-9._/:@-])([A-Za-z0-9][A-Za-z0-9-]{0,38})/([A-Za-z0-9._-]{1,100})(?![A-Za-z0-9_/-])")
TRAILING_PUNCTUATION = ".,;:!?"
# Slash pairs that read as words, never as repositories. Filtering them saves a GitHub call per message.
NOT_REPOS = {
	"and/or", "or/and", "either/or", "and/and", "he/she", "she/he", "his/her", "him/her", "yes/no", "true/false",
	"on/off", "in/out", "i/o", "w/o", "n/a", "a/b", "read/write", "input/output", "client/server", "pros/cons",
	"before/after", "dev/prod", "x/y", "km/h", "per/day",
}  # fmt: skip


def telemetry_from_env() -> Track | None:
	missing = [name for name in ("MS_PROJECT_ID", "MS_INGEST_KEY") if not os.environ.get(name, "").strip()]
	if missing:
		LOGGER.warning("Merry Shipmas chat telemetry skipped: %s not set", ", ".join(missing))
		return None
	return track_shipmas_user


def repo_candidates(text: str) -> tuple[list[RepoRef], list[RepoRef]]:
	"""Returns (repositories named by URL, bare `owner/repo` pairs). Bare pairs still need GitHub to confirm them."""
	urls = [repo for match in GITHUB_URL.finditer(text) if (repo := parse_repo(match.group().rstrip(TRAILING_PUNCTUATION)))]
	bare = []
	for owner, name in BARE_REPO.findall(GITHUB_URL.sub(" ", text)):
		name = name.rstrip(".")
		if (owner.isdigit() and name.isdigit()) or f"{owner}/{name}".lower() in NOT_REPOS:
			continue
		if repo := parse_repo(f"{owner}/{name}"):
			bare.append(repo)
	return urls, bare


def deep_link(repo: RepoRef, lang: Lang, sha: str | None) -> str:
	link = f"{SITE_URL}/tour/{repo.owner}/{repo.name}?lang={lang}"
	return f"{link}&sha={sha}" if sha else link


_LABELS: dict[Lang, dict[str, str]] = {
	"en": {
		"files": "{files} files",
		"architecture": "Architecture",
		"of_nodes": "{shown} of {total} components",
		"highlights": "Highlights",
		"risks": "Risks",
		"agents": "Agents",
		"seconds": "{value} s",
		"tour": "Open the interactive tour",
		"partial": "Auditor did not finish ({reason}). Retry the review on the web.",
		"timeout": "timed out",
		"failed": "failed",
		"skipped": "skipped",
		"stale": "GitHub is rate-limiting requests, so this is the cached result from {when}.",
		"analyzing": "Analyzing **{repo}**. The crew is still working:",
		"follow_up": "I will send the full card as soon as the crew finishes.",
		"web": "RepoCrew on the web",
	},
	"zh": {
		"files": "{files} 个文件",
		"architecture": "系统结构",
		"of_nodes": "共 {total} 个组件，列出 {shown} 个",
		"highlights": "亮点",
		"risks": "槽点",
		"agents": "专家",
		"seconds": "{value} 秒",
		"tour": "打开交互漫游图",
		"partial": "Auditor 未完成（{reason}），可以在网页上重试评审。",
		"timeout": "超时",
		"failed": "失败",
		"skipped": "跳过",
		"stale": "GitHub 正在限流，以下是 {when} 的缓存结果。",
		"analyzing": "正在分析 **{repo}**，专家们还在干活：",
		"follow_up": "全部跑完后，我会再发一张完整卡片。",
		"web": "RepoCrew 网页版",
	},
	"ja": {
		"files": "ファイル {files} 件",
		"architecture": "システム構成",
		"of_nodes": "全 {total} コンポーネントのうち {shown} 件",
		"highlights": "良い点",
		"risks": "リスク",
		"agents": "エージェント",
		"seconds": "{value} 秒",
		"tour": "インタラクティブツアーを開く",
		"partial": "Auditor は完了しませんでした（{reason}）。レビューはウェブで再試行できます。",
		"timeout": "タイムアウト",
		"failed": "失敗",
		"skipped": "スキップ",
		"stale": "GitHub のレート制限中のため、{when} 時点のキャッシュ結果を表示しています。",
		"analyzing": "**{repo}** を分析中です。エージェントが作業を続けています：",
		"follow_up": "完了したら完全版のカードをお送りします。",
		"web": "RepoCrew ウェブ版",
	},
	"ko": {
		"files": "파일 {files}개",
		"architecture": "시스템 구조",
		"of_nodes": "전체 {total}개 구성 요소 중 {shown}개",
		"highlights": "장점",
		"risks": "위험",
		"agents": "에이전트",
		"seconds": "{value}초",
		"tour": "인터랙티브 투어 열기",
		"partial": "Auditor가 완료하지 못했습니다({reason}). 웹에서 리뷰를 다시 시도할 수 있습니다.",
		"timeout": "시간 초과",
		"failed": "실패",
		"skipped": "건너뜀",
		"stale": "GitHub 요청 한도에 걸려 {when} 시점의 캐시 결과를 보여 드립니다.",
		"analyzing": "**{repo}**를 분석하는 중입니다. 에이전트들이 작업하고 있습니다:",
		"follow_up": "모두 끝나면 전체 카드를 보내 드리겠습니다.",
		"web": "RepoCrew 웹",
	},
}

_ERRORS: dict[ErrorCode, dict[Lang, str]] = {
	"invalid_input": {
		"en": "That does not look like a public GitHub repository.",
		"zh": "这看起来不是一个公开的 GitHub 仓库。",
		"ja": "公開 GitHub リポジトリではないようです。",
		"ko": "공개 GitHub 저장소가 아닌 것 같습니다.",
	},
	"repo_not_found": {
		"en": "I could not find **{repo}** on GitHub, or it is not public.",
		"zh": "在 GitHub 上找不到 **{repo}**，或者它不是公开仓库。",
		"ja": "GitHub で **{repo}** が見つからないか、公開されていません。",
		"ko": "GitHub에서 **{repo}**를 찾을 수 없거나 공개 저장소가 아닙니다.",
	},
	"repo_empty": {
		"en": "**{repo}** is empty, so there is nothing to analyze yet.",
		"zh": "**{repo}** 是空仓库，暂时没有可分析的内容。",
		"ja": "**{repo}** は空のため、まだ分析できる内容がありません。",
		"ko": "**{repo}**는 비어 있어 아직 분석할 내용이 없습니다.",
	},
	"repo_no_code": {
		"en": "**{repo}** has no source code to analyze. It looks like docs or a list.",
		"zh": "**{repo}** 没有可分析的源码，看起来是文档或列表仓库。",
		"ja": "**{repo}** には分析できるソースコードがありません。ドキュメントやリストのようです。",
		"ko": "**{repo}**에는 분석할 소스 코드가 없습니다. 문서나 목록 저장소로 보입니다.",
	},
	"github_rate_limited": {
		"en": "GitHub is rate-limiting requests right now. Try again in {seconds} seconds.",
		"zh": "GitHub 正在限流，请 {seconds} 秒后再试。",
		"ja": "GitHub のレート制限中です。{seconds} 秒後にもう一度お試しください。",
		"ko": "GitHub 요청 한도에 걸렸습니다. {seconds}초 후에 다시 시도해 주세요.",
	},
	"github_unavailable": {
		"en": "GitHub is not responding right now. Try again in a minute.",
		"zh": "GitHub 暂时没有响应，请一分钟后再试。",
		"ja": "GitHub が応答していません。1 分後にもう一度お試しください。",
		"ko": "GitHub가 응답하지 않습니다. 1분 후에 다시 시도해 주세요.",
	},
	"backend_unavailable": {
		"en": "The analysis service is offline right now. Cached repositories still open on the web.",
		"zh": "分析服务暂时离线，已缓存的仓库仍可在网页上打开。",
		"ja": "分析サービスは現在オフラインです。キャッシュ済みのリポジトリはウェブで開けます。",
		"ko": "분석 서비스가 지금 오프라인입니다. 캐시된 저장소는 웹에서 계속 열 수 있습니다.",
	},
	"agent_timeout": {
		"en": "One of the agents did not answer in time. Try again in a minute.",
		"zh": "有一位专家没有按时回应，请一分钟后再试。",
		"ja": "エージェントの 1 体が時間内に応答しませんでした。1 分後にもう一度お試しください。",
		"ko": "에이전트 하나가 제시간에 응답하지 않았습니다. 1분 후에 다시 시도해 주세요.",
	},
	"llm_unavailable": {
		"en": "The language model is unavailable right now. Try again in a minute.",
		"zh": "语言模型暂时不可用，请一分钟后再试。",
		"ja": "言語モデルが現在利用できません。1 分後にもう一度お試しください。",
		"ko": "언어 모델을 지금 사용할 수 없습니다. 1분 후에 다시 시도해 주세요.",
	},
	"llm_invalid_output": {
		"en": "The model's answer failed validation, so nothing was published. Try again in a minute.",
		"zh": "模型的回答没有通过校验，结果未发布，请一分钟后再试。",
		"ja": "モデルの回答が検証に通らなかったため、結果は公開されていません。1 分後にもう一度お試しください。",
		"ko": "모델의 답변이 검증을 통과하지 못해 결과를 게시하지 않았습니다. 1분 후에 다시 시도해 주세요.",
	},
	"client_rate_limited": {
		"en": "You have started many analyses recently. Try again in {seconds} seconds.",
		"zh": "你最近发起的分析较多，请 {seconds} 秒后再试。",
		"ja": "最近の分析リクエストが多すぎます。{seconds} 秒後にもう一度お試しください。",
		"ko": "최근 분석 요청이 많았습니다. {seconds}초 후에 다시 시도해 주세요.",
	},
}


def _seconds(duration_ms: int, lang: Lang) -> str:
	return _LABELS[lang]["seconds"].format(value=f"{duration_ms / 1000:.1f}")


def full_card(analysis: Analysis, lang: Lang, stale: bool = False) -> str:
	"""V1-07: fullName@short sha, one-line overview, up to 6 nodes with a path, 1-2 highlights and risks, agents, deep link."""
	labels = _LABELS[lang]
	repo, sha = analysis.repo, analysis.repo.commitSha
	languages = sorted(analysis.scout.languages.items(), key=lambda item: -item[1])
	meta = [languages[0][0]] if languages else []
	meta.append(labels["files"].format(files=analysis.scout.coverage.totalFiles))
	lines = [f"**{repo.fullName}@{sha[:7]}** · {' · '.join(meta)}", "", analysis.map.headline]
	if stale:
		lines += ["", labels["stale"].format(when=analysis.createdAt[:16].replace("T", " ") + " UTC")]
	nodes = analysis.map.nodes[:MAX_CARD_NODES]
	lines += ["", f"**{labels['architecture']}** · {labels['of_nodes'].format(shown=len(nodes), total=len(analysis.map.nodes))}"]
	lines += [f"- **{node.label}** · `{node.files[0].path}`" for node in nodes]
	if analysis.audit:
		for kind in ("highlights", "risks"):
			wanted = "highlight" if kind == "highlights" else "risk"
			findings = [f for f in analysis.audit.findings if f.type == wanted][:MAX_CARD_FINDINGS]
			if findings:
				lines += ["", f"**{labels[kind]}**"] + [f"- {f.title} · `{f.evidence[0].path}`" for f in findings]
	else:
		auditor = next((s for s in analysis.stages if s.stage == "auditor"), None)
		reason = labels["timeout"] if auditor and auditor.status == "timeout" else labels["failed"]
		lines += ["", labels["partial"].format(reason=reason)]
	lines += ["", f"**{labels['agents']}**"]
	for record in analysis.stages:
		detail = [f"`{record.agentAddress}`", _seconds(record.durationMs, lang) if record.status == "done" else labels[record.status]]
		if record.model:
			detail.append(record.model)
		lines.append(f"- {record.stage.capitalize()} · {' · '.join(detail)}")
	lines += ["", f"[{labels['tour']}]({deep_link(repo, lang, sha)})"]
	return "\n".join(lines)


def first_card(events: list[StageEvent], repo: RepoRef, lang: Lang, sha: str | None) -> str:
	"""The soft-line card (PRD 5.5): what has finished so far, at least the Scout summary and the deep link."""
	labels = _LABELS[lang]
	scout = next((e.result for e in events if e.stage == "scout" and e.status == "done"), None)
	sha = sha or (scout.repo.commitSha if scout else None)
	name = f"{repo.owner}/{repo.name}@{sha[:7]}" if sha else f"{repo.owner}/{repo.name}"
	progress = [f"- {e.line}" for e in events if e.stage != "run" and e.status != "started" and e.line]
	lines = [labels["analyzing"].format(repo=name), *progress, "", labels["follow_up"], "", f"[{labels['tour']}]({deep_link(repo, lang, sha)})"]
	return "\n".join(lines)


def error_card(code: ErrorCode, lang: Lang, repo: RepoRef | None, retry_after_sec: int | None) -> str:
	name = f"{repo.owner}/{repo.name}" if repo else ""
	message = _ERRORS[code][lang].format(repo=name, seconds=retry_after_sec or 60)
	return f"{message}\n\n[{_LABELS[lang]['web']}]({SITE_URL})"


def final_card(log: "RunLog", repo: RepoRef, lang: Lang) -> str:
	last = log.events[-1]
	if last.analysis:
		return full_card(last.analysis, lang)
	return error_card(last.error or "agent_timeout", lang, repo, None)


class Chat:
	def __init__(self, service: "Service", track: Track | None, soft_line_sec: float = CHAT_SOFT_LINE_SEC, clock: Callable[[], float] = time.monotonic):
		self.service = service
		self.track = track
		self.soft_line_sec = soft_line_sec
		self.clock = clock

	def protocol(self) -> Protocol:
		protocol = Protocol(spec=chat_protocol_spec)
		protocol.on_message(ChatMessage)(self.handle)
		protocol.on_message(ChatAcknowledgement)(self.acknowledged)
		return protocol

	async def handle(self, ctx: Context, sender: str, msg: ChatMessage) -> None:
		began = self.clock()
		await ctx.send(sender, ChatAcknowledgement(timestamp=datetime.now(timezone.utc), acknowledged_msg_id=msg.msg_id))
		text = "\n".join(item.text for item in msg.content if isinstance(item, TextContent)).strip()
		if not text:
			return  # session control frames and empty text: no reply, no telemetry (V1-09)
		if self.track:
			self.track(sender)  # hashes the sender and posts from a worker thread; never delays the reply

		async def send(markdown: str) -> None:
			await ctx.send(sender, ChatMessage(timestamp=datetime.now(timezone.utc), msg_id=uuid4(), content=[TextContent(text=markdown)]))

		await self.answer(text, sender, send, began)

	async def acknowledged(self, ctx: Context, sender: str, msg: ChatAcknowledgement) -> None:
		ctx.logger.debug(f"ack from {sender} for {msg.acknowledged_msg_id}")

	async def answer(self, text: str, sender: str, send: Send, began: float | None = None) -> None:
		began = self.clock() if began is None else began
		lang = detect_chat_lang(text)
		target = await self.find_repo(text)
		if target is None:
			await send(usage_text(lang))
			return
		repo, sha = target
		request = RunRequest(repo=repo_key(repo), lang=lang, sha=sha)
		response = await self.service.request_run(request, client=CHAT_CLIENT_PREFIX + sender)
		if response.analysis:
			await send(full_card(response.analysis, lang, stale=bool(response.stale)))
			return
		if response.error or not response.runId or not (log := self.service.registry.get(response.runId)):
			await send(error_card(response.error or "backend_unavailable", lang, repo, response.retryAfterSec))
			return
		if not await log.wait(self.soft_line_sec - (self.clock() - began)):
			await send(first_card(log.events, repo, lang, sha))
			await log.wait(CHAT_FINAL_WAIT_SEC)
		await send(final_card(log, repo, lang) if log.done else error_card("agent_timeout", lang, repo, None))

	async def find_repo(self, text: str) -> tuple[RepoRef, str | None] | None:
		urls, bare = repo_candidates(text)
		if urls:
			return urls[0], None
		if not bare:
			return None
		repo = bare[0]
		if sha := self.service.cache.get_head(repo):
			return repo, sha
		# PRD J3: a bare owner/repo only starts the crew once GitHub confirms it exists. The HEAD it returns is reused.
		try:
			sha = await self.service.github.resolve_head(repo, Usage())
		except GithubError as error:
			return None if error.code == "repo_not_found" else (repo, None)
		self.service.cache.put_head(repo, sha)
		return repo, sha
