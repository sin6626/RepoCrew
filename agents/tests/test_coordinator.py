from datetime import datetime, timezone
from uuid import uuid4

import pytest
from uagents_core.contrib.protocols.chat import (
	ChatAcknowledgement,
	ChatMessage,
	StartSessionContent,
	TextContent,
)

from repocrew.coordinator import handle_chat
from repocrew.lang import usage_text

SENDER = "agent1qtestsender"


class FakeContext:
	def __init__(self):
		self.sent = []

	async def send(self, destination, message):
		self.sent.append((destination, message))


def chat(*content):
	return ChatMessage(timestamp=datetime.now(timezone.utc), msg_id=uuid4(), content=list(content))


@pytest.mark.parametrize(
	("text", "lang"),
	[
		("analyze pallets/flask", "en"),
		("看看 expressjs/express", "zh"),
		("このリポジトリを見て", "ja"),
		("저장소를 분석해 줘", "ko"),
	],
)
async def test_acknowledges_then_replies_with_usage_in_message_language(text, lang):
	ctx = FakeContext()
	msg = chat(TextContent(text=text))

	await handle_chat(ctx, SENDER, msg)

	(ack_to, ack), (reply_to, reply) = ctx.sent
	assert ack_to == reply_to == SENDER
	assert isinstance(ack, ChatAcknowledgement)
	assert ack.acknowledged_msg_id == msg.msg_id
	assert isinstance(reply, ChatMessage)
	assert reply.content[0].text == usage_text(lang)


async def test_session_frame_without_text_is_only_acknowledged():
	ctx = FakeContext()

	await handle_chat(ctx, SENDER, chat(StartSessionContent()))

	assert [type(message) for _, message in ctx.sent] == [ChatAcknowledgement]
