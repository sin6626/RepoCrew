import asyncio
from datetime import datetime, timezone
from uuid import uuid4

from uagents import Agent, Context, Protocol
from uagents_core.contrib.protocols.chat import (
	ChatAcknowledgement,
	ChatMessage,
	TextContent,
	chat_protocol_spec,
)

from repocrew.config import AGENTS_DIR, Settings, load_settings, use_certifi_ca_bundle
from repocrew.lang import detect_chat_lang, usage_text

chat_proto = Protocol(spec=chat_protocol_spec)


def compose_reply(text: str) -> str:
	return usage_text(detect_chat_lang(text))


async def handle_chat(ctx: Context, sender: str, msg: ChatMessage) -> None:
	await ctx.send(
		sender,
		ChatAcknowledgement(timestamp=datetime.now(timezone.utc), acknowledged_msg_id=msg.msg_id),
	)
	text = "\n".join(item.text for item in msg.content if isinstance(item, TextContent)).strip()
	if not text:
		return
	await ctx.send(
		sender,
		ChatMessage(
			timestamp=datetime.now(timezone.utc),
			msg_id=uuid4(),
			content=[TextContent(text=compose_reply(text))],
		),
	)


async def handle_ack(ctx: Context, sender: str, msg: ChatAcknowledgement) -> None:
	ctx.logger.debug(f"ack from {sender} for {msg.acknowledged_msg_id}")


chat_proto.on_message(ChatMessage)(handle_chat)
chat_proto.on_message(ChatAcknowledgement)(handle_ack)


def build_agent(settings: Settings) -> Agent:
	port = settings.ports["coordinator"]
	is_prod = settings.profile == "prod"
	agent = Agent(
		name="repocrew",
		seed=settings.seed("coordinator"),
		port=port,
		mailbox=settings.mailbox,
		endpoint=None if settings.mailbox else [f"http://127.0.0.1:{port}/submit"],
		readme_path=str(AGENTS_DIR / "AGENTVERSE_README.md") if is_prod else None,
		publish_agent_details=is_prod,
	)
	agent.include(chat_proto, publish_manifest=is_prod)
	return agent


if __name__ == "__main__":
	# uAgents reads the current loop in Agent.__init__; Python 3.14 no longer creates one implicitly.
	asyncio.set_event_loop(asyncio.new_event_loop())
	use_certifi_ca_bundle()
	build_agent(load_settings()).run()
