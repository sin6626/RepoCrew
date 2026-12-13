import asyncio
from typing import Any, TypeVar

from uagents import Agent, Model
from uagents.communication import send_sync_message
from uagents.resolver import RulesBasedResolver
from uagents_core.identity import Identity
from uagents_core.registration import AgentRegistrationPolicy

from repocrew.config import AGENT_NAMES, AgentName, Settings

Response = TypeVar("Response", bound=Model)

DELIVERY_RETRY_SEC = 0.5
SYNC_ENVELOPE_TIMEOUT_SEC = 60


class NoRegistration(AgentRegistrationPolicy):
	async def register(self, *args: Any, **kwargs: Any) -> None:
		return None


def use_fresh_event_loop() -> None:
	asyncio.set_event_loop(asyncio.new_event_loop())


def agent_addresses(settings: Settings) -> dict[AgentName, str]:
	return {name: Identity.from_seed(settings.seed(name), 0).address for name in AGENT_NAMES}


def local_endpoint(settings: Settings, name: AgentName) -> str:
	return f"http://127.0.0.1:{settings.ports[name]}/submit"


def specialist_resolver(settings: Settings) -> RulesBasedResolver:
	addresses = agent_addresses(settings)
	return RulesBasedResolver({addresses[name]: local_endpoint(settings, name) for name in AGENT_NAMES if name != "coordinator"})


def specialist_agent(name: AgentName, settings: Settings) -> Agent:
	return Agent(
		name=f"repocrew-{name}",
		seed=settings.seed(name),
		port=settings.ports[name],
		endpoint=[local_endpoint(settings, name)],
		mailbox=False,
		registration_policy=NoRegistration(),
		enable_agent_inspector=False,
		publish_agent_details=False,
		report_events=False,
		handle_messages_concurrently=True,
		mark_inactive_on_shutdown=False,
	)


async def call_specialist(destination: str, message: Model, response_type: type[Response], resolver: RulesBasedResolver) -> Response:
	while True:
		# uAgents keys pending sync replies by sender address (uagents/asgi.py `_queries[env.sender]`), so concurrent requests need distinct senders.
		reply = await send_sync_message(
			destination,
			message,
			response_type=response_type,
			sender=Identity.generate(),
			resolver=resolver,
			timeout=SYNC_ENVELOPE_TIMEOUT_SEC,
		)
		if isinstance(reply, response_type):
			return reply
		await asyncio.sleep(DELIVERY_RETRY_SEC)
