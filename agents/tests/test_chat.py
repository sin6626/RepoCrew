import asyncio
import json
import logging
import os
import re
import time
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

import httpx
import pytest
import respx
from aiohttp import test_utils, web
from uagents_core.contrib.protocols.chat import (
	ChatAcknowledgement,
	ChatMessage,
	EndSessionContent,
	StartSessionContent,
	TextContent,
)

from repocrew.chat import _LABELS, Chat, first_card, full_card, repo_candidates, telemetry_from_env
from repocrew.coordinator import RunRegistry
from repocrew.fetch_users_ping import track_shipmas_user
from repocrew.lang import SITE_URL, stage_line, usage_text
from repocrew.models import RepoRef

SENDER = "agent1qtestsender"
SHA = "49943b5a94413a530761350f04e896f76e8d620e"
FLASK = RepoRef(owner="pallets", name="flask")
SNAPSHOTS = Path(__file__).parent / "snapshots" / "chat"
LANGS = ("en", "zh", "ja", "ko")


class FakeContext:
	def __init__(self):
		self.sent = []

	async def send(self, destination, message):
		self.sent.append((destination, message))


def chat(*content):
	return ChatMessage(timestamp=datetime.now(timezone.utc), msg_id=uuid4(), content=list(content))


class Replies:
	def __init__(self):
		self.texts: list[str] = []
		self.at: list[float] = []

	async def __call__(self, text):
		self.texts.append(text)
		self.at.append(time.monotonic())


def head(sha=SHA):
	return httpx.Response(200, json={"sha": sha}, headers={"x-ratelimit-remaining": "4000"})


def match_snapshot(name: str, text: str) -> None:
	path = SNAPSHOTS / name
	if os.environ.get("UPDATE_SNAPSHOTS") == "1":
		path.parent.mkdir(parents=True, exist_ok=True)
		path.write_text(text + "\n")
	assert text + "\n" == path.read_text(), f"{name} changed; rerun with UPDATE_SNAPSHOTS=1 after reviewing the diff"


# --- repository detection -------------------------------------------------------------------------------------------


@pytest.mark.parametrize(
	("text", "urls", "bare"),
	[
		("analyze https://github.com/pallets/flask", ["pallets/flask"], []),
		("看看 github.com/expressjs/express 的结构", ["expressjs/express"], []),
		("https://github.com/Pallets/Flask/tree/main/src please", ["pallets/flask"], []),
		("https://github.com/pallets/flask.git.", ["pallets/flask"], []),
		("look at pallets/flask.", [], ["pallets/flask"]),
		("看看expressjs/express怎么样", [], ["expressjs/express"]),
		("这个方案 24/7 可用吗，and/or 怎么选", [], []),
		("https://gitlab.com/a/b and http://localhost/foo/bar", [], []),
		("yes/no, true/false, 12/15, w/o", [], []),
	],
)
def test_repo_candidates_cover_v1_01_forms_and_skip_word_pairs(text, urls, bare):
	found_urls, found_bare = repo_candidates(text)
	assert [f"{r.owner}/{r.name}" for r in found_urls] == urls
	assert [f"{r.owner}/{r.name}" for r in found_bare] == bare


async def test_24_7_and_or_gets_chinese_usage_without_github_or_the_crew(world):
	service, specialists = world
	replies = Replies()
	with respx.mock(assert_all_called=False) as router:
		github = router.route(host="api.github.com").mock(return_value=httpx.Response(500))
		began = time.monotonic()
		await Chat(service, None).answer("这个方案 24/7 可用吗，and/or 怎么选", SENDER, replies)
	assert replies.texts == [usage_text("zh")]
	assert time.monotonic() - began < 3
	assert github.call_count == 0 and specialists.calls == {}


@respx.mock
async def test_a_bare_pair_github_does_not_know_gets_usage(world):
	service, specialists = world
	route = respx.get("https://api.github.com/repos/foo/bar/commits/HEAD").mock(return_value=httpx.Response(404, json={"message": "Not Found"}))
	replies = Replies()
	await Chat(service, None).answer("please check foo/bar", SENDER, replies)
	assert replies.texts == [usage_text("en")]
	assert route.call_count == 1 and specialists.calls == {}


@respx.mock
async def test_a_bare_repo_is_confirmed_once_then_runs_on_that_head(world):
	service, specialists = world
	route = respx.get("https://api.github.com/repos/pallets/flask/commits/HEAD").mock(return_value=head())
	replies = Replies()
	await Chat(service, None).answer("看看 pallets/flask", SENDER, replies)
	assert route.call_count == 1
	assert specialists.calls == {"scout": 1, "architect": 1, "auditor": 1}
	assert len(replies.texts) == 1 and replies.texts[0].startswith("**pallets/flask@49943b5**")
	assert f"{SITE_URL}/tour/pallets/flask?lang=zh&sha={SHA}" in replies.texts[0]


# --- soft line, failures, limits ------------------------------------------------------------------------------------


@respx.mock
async def test_past_the_soft_line_the_scout_card_goes_first_then_the_full_card(world):
	service, specialists = world
	respx.get("https://api.github.com/repos/pallets/flask/commits/HEAD").mock(return_value=head())
	specialists.slow = {"architect": 0.3, "auditor": 0.25}
	replies = Replies()
	began = time.monotonic()
	await Chat(service, None, soft_line_sec=0.12).answer("analyze https://github.com/pallets/flask", SENDER, replies)
	first, full = replies.texts
	assert replies.at[0] - began < 0.25 < replies.at[1] - began
	assert "Analyzing **pallets/flask@49943b5**" in first
	assert "- read" in first.splitlines(), "the Scout summary line must be in the soft-line card"
	assert "**Architecture**" not in first
	assert f"({SITE_URL}/tour/pallets/flask?lang=en&sha={SHA})" in first
	assert full.startswith("**pallets/flask@49943b5**") and "**Highlights**" in full


@respx.mock
async def test_before_the_soft_line_only_the_full_card_is_sent(world):
	service, _ = world
	respx.get("https://api.github.com/repos/pallets/flask/commits/HEAD").mock(return_value=head())
	replies = Replies()
	await Chat(service, None).answer("analyze https://github.com/pallets/flask", SENDER, replies)
	assert len(replies.texts) == 1 and "**Risks**" in replies.texts[0]
	cached = Replies()
	await Chat(service, None).answer("analyze https://github.com/pallets/flask", SENDER, cached)
	assert cached.texts == replies.texts


@respx.mock
async def test_failed_and_partial_runs_get_clear_cards_in_the_users_language(world):
	service, specialists = world
	respx.get(url__regex=r"https://api\.github\.com/repos/pallets/flask\d/commits/HEAD").mock(side_effect=lambda request: head(request.url.path.split("/")[3][-1] * 40))
	specialists.hang = {"scout"}
	failed = Replies()
	await Chat(service, None).answer("看看 https://github.com/pallets/flask1", SENDER, failed)
	assert failed.texts == [f"有一位专家没有按时回应，请一分钟后再试。\n\n[RepoCrew 网页版]({SITE_URL})"]
	specialists.hang = {"auditor"}
	partial = Replies()
	await Chat(service, None).answer("このリポジトリ https://github.com/pallets/flask2 を見て", SENDER, partial)
	(card,) = partial.texts
	assert "Auditor は完了しませんでした（タイムアウト）" in card and "**良い点**" not in card


@respx.mock
async def test_each_sender_gets_five_chat_cold_starts_per_ten_minutes(world):
	service, _ = world
	respx.get(url__regex=r"https://api\.github\.com/repos/pallets/flask\d/commits/HEAD").mock(side_effect=lambda request: head(request.url.path.split("/")[3][-1] * 40))
	for i in range(1, 6):
		replies = Replies()
		await Chat(service, None).answer(f"analyze https://github.com/pallets/flask{i}", SENDER, replies)
		assert replies.texts[-1].startswith(f"**pallets/flask{i}@")
	limited = Replies()
	await Chat(service, None).answer("看看 https://github.com/pallets/flask6", SENDER, limited)
	(card,) = limited.texts
	assert card.startswith("你最近发起的分析较多，请 ") and int(re.search(r"请 (\d+) 秒后", card).group(1)) > 0
	other = Replies()
	await Chat(service, None).answer("analyze https://github.com/pallets/flask7", "agent1qsomeoneelse", other)
	assert other.texts[-1].startswith("**pallets/flask7@")


# --- card templates -------------------------------------------------------------------------------------------------


def scout_events(lang, flask_snapshot):
	log = RunRegistry({name: f"agent1q{name}" for name in ("coordinator", "scout", "architect", "auditor")}, clock=lambda: 0.0).create()
	log.emit("run", "started")
	log.emit("scout", "started", line=stage_line("scout_started", lang, repo="pallets/flask", sha="49943b5"))
	summary = {"repo": flask_snapshot.repo, "languages": flask_snapshot.languages, "coverage": flask_snapshot.coverage, "fetchedAt": flask_snapshot.fetchedAt}
	line = stage_line("scout_done", lang, repo="pallets/flask", sha="49943b5", files=236, language="Python", share="100%", entry="src/flask/cli.py")
	log.emit("scout", "done", line=line, result=summary)
	log.emit("architect", "started", line=stage_line("architect_started", lang))
	log.emit("auditor", "started", line=stage_line("auditor_started", lang))
	return log.events


@pytest.mark.parametrize("lang", LANGS)
def test_full_card_snapshot_carries_every_v1_07_field(lang, analyses):
	analysis = analyses[lang]
	card = full_card(analysis, lang)
	match_snapshot(f"full.{lang}.md", card)
	lines = card.splitlines()
	assert lines[0].startswith("**pallets/flask@49943b5**")
	assert analysis.map.headline in lines
	node_lines = [line for line in lines if line.startswith("- **")]
	assert 1 <= len(node_lines) <= 6 and all(line.endswith("`") for line in node_lines)
	for label, kind in (("highlights", "highlight"), ("risks", "risk")):
		start = lines.index(f"**{_LABELS[lang][label]}**")
		items = [line for line in lines[start + 1 :] if line.startswith("- ")][:2]
		titles = {f.title for f in analysis.audit.findings if f.type == kind}
		assert 1 <= len(items) <= 2 and all(item.split(" · ")[0][2:] in titles and item.endswith("`") for item in items)
	for record in analysis.stages:
		assert any(f"`{record.agentAddress}`" in line and record.stage.capitalize() in line for line in lines)
	assert lines[-1] == f"[{_LABELS[lang]['tour']}]({SITE_URL}/tour/pallets/flask?lang={lang}&sha={SHA})"


@pytest.mark.parametrize("lang", LANGS)
def test_soft_line_card_snapshot_has_the_scout_summary_and_deep_link(lang, flask_snapshot):
	card = first_card(scout_events(lang, flask_snapshot), FLASK, lang, None)
	match_snapshot(f"first.{lang}.md", card)
	assert stage_line("scout_done", lang, repo="pallets/flask", sha="49943b5", files=236, language="Python", share="100%", entry="src/flask/cli.py") in card
	assert card.endswith(f"({SITE_URL}/tour/pallets/flask?lang={lang}&sha={SHA})")


@pytest.mark.parametrize("lang", ("zh", "ja", "ko"))
def test_cards_in_other_languages_carry_no_english_labels(lang, analyses, flask_snapshot):
	partial = analyses[lang].copy(update={"status": "partial", "audit": None})
	cards = [full_card(analyses[lang], lang), full_card(partial, lang, stale=True), first_card(scout_events(lang, flask_snapshot), FLASK, lang, SHA)]
	english = [part.strip(" .()") for value in _LABELS["en"].values() for part in re.split(r"\{\w+\}", value) if len(part.strip(" .()")) > 2]
	for card in cards:
		assert not [word for word in english if word in card]


# --- protocol, acknowledgements and telemetry -----------------------------------------------------------------------


@pytest.mark.parametrize(("text", "lang"), [("analyze nothing here", "en"), ("看看这个", "zh"), ("このリポジトリを見て", "ja"), ("저장소를 분석해 줘", "ko")])
async def test_acknowledges_then_replies_with_usage_in_message_language(world, text, lang):
	service, _ = world
	ctx = FakeContext()
	msg = chat(TextContent(text=text))
	await Chat(service, None).handle(ctx, SENDER, msg)
	(ack_to, ack), (reply_to, reply) = ctx.sent
	assert ack_to == reply_to == SENDER
	assert isinstance(ack, ChatAcknowledgement) and ack.acknowledged_msg_id == msg.msg_id
	assert reply.content[0].text == usage_text(lang)


@pytest.fixture
async def ingest(monkeypatch):
	received: list[dict] = []
	behaviour = {"status": 200, "delay": 0.0}

	async def users(request):
		received.append({"body": await request.text(), "key": request.headers.get("X-MS-Ingest-Key")})
		await asyncio.sleep(behaviour["delay"])
		return web.json_response({"ok": True}, status=behaviour["status"])

	app = web.Application()
	app.router.add_post("/api/v1/public/users", users)
	server = test_utils.TestServer(app)
	await server.start_server()
	monkeypatch.setenv("MS_PROJECT_ID", "proj_test")
	monkeypatch.setenv("MS_INGEST_KEY", "ingest-test-key")
	monkeypatch.setenv("MS_USERS_ENDPOINT", str(server.make_url("/api/v1/public/users")))
	yield received, behaviour
	await server.close()


async def wait_for(received, count, timeout=2.0):
	deadline = time.monotonic() + timeout
	while len(received) < count and time.monotonic() < deadline:
		await asyncio.sleep(0.02)


async def test_telemetry_skips_empty_text_and_session_frames(world, ingest):
	service, _ = world
	received, _ = ingest
	for frame in (chat(TextContent(text="   ")), chat(StartSessionContent()), chat(EndSessionContent()), chat()):
		ctx = FakeContext()
		await Chat(service, track_shipmas_user).handle(ctx, SENDER, frame)
		assert [type(message) for _, message in ctx.sent] == [ChatAcknowledgement]
	await asyncio.sleep(0.3)
	assert received == []


async def test_telemetry_on_text_hashes_the_sender(world, ingest):
	service, _ = world
	received, _ = ingest
	await Chat(service, track_shipmas_user).handle(FakeContext(), SENDER, chat(TextContent(text="hello")))
	await wait_for(received, 1)
	(ping,) = received
	body = json.loads(ping["body"])
	assert set(body) == {"project_id", "channel", "hashed_person_id"}
	assert body["project_id"] == "proj_test" and body["channel"] == "fetch" and body["hashed_person_id"].startswith("u_")
	assert SENDER not in ping["body"] and SENDER.removeprefix("agent1q") not in ping["body"]
	assert ping["key"] == "ingest-test-key"


@pytest.mark.parametrize("failure", [{"status": 500, "delay": 0.0}, {"status": 200, "delay": 5.0}])
async def test_a_failing_or_hanging_ingest_never_delays_the_reply(world, ingest, failure):
	service, _ = world
	received, behaviour = ingest
	behaviour.update(failure)
	ctx = FakeContext()
	began = time.monotonic()
	await Chat(service, track_shipmas_user).handle(ctx, SENDER, chat(TextContent(text="hello")))
	assert time.monotonic() - began < 0.5
	assert ctx.sent[-1][1].content[0].text == usage_text("en")
	await wait_for(received, 1)
	assert len(received) == 1


async def test_without_ms_settings_telemetry_is_skipped_and_logged(world, ingest, monkeypatch, caplog):
	service, _ = world
	received, _ = ingest
	monkeypatch.delenv("MS_INGEST_KEY")
	with caplog.at_level(logging.WARNING, logger="repocrew.chat"):
		track = telemetry_from_env()
	assert track is None and "MS_INGEST_KEY" in caplog.text and "skipped" in caplog.text
	await Chat(service, track).handle(FakeContext(), SENDER, chat(TextContent(text="hello")))
	await asyncio.sleep(0.3)
	assert received == []
