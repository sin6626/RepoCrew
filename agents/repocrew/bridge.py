import hmac
import ipaddress
import os
import socket
from typing import Protocol

from aiohttp import web
from pydantic.v1 import ValidationError
from uagents.utils import get_logger

from repocrew.models import AskApiRequest, Contract, DuelApiRequest, EventsResponse, JobResponse, RunRequest, RunResponse

MAX_BODY_BYTES = 256 * 1024
HOST = "127.0.0.1"
LOGGER = get_logger("repocrew.bridge")


class RunService(Protocol):
	async def request_run(self, request: RunRequest, client: str) -> RunResponse: ...

	def events(self, run_id: str, after: int) -> EventsResponse | None: ...

	async def request_ask(self, request: AskApiRequest, client: str) -> JobResponse: ...

	async def request_duel(self, request: DuelApiRequest, client: str) -> JobResponse: ...


def bridge_secret() -> str:
	secret = os.environ.get("BRIDGE_SECRET", "").strip()
	if not secret:
		raise RuntimeError("BRIDGE_SECRET missing: the Coordinator refuses to open an unauthenticated bridge")
	return secret


def client_key(request: web.Request) -> str:
	# Behind Pages Functions the peer is always cloudflared, so the browser IP only survives in headers. Pages copies it
	# into X-Client-IP because Cloudflare may rewrite CF-Connecting-IP on cross-zone subrequests to one fixed address.
	# Only requests with the bridge secret get here, so neither header can come from a browser.
	return address_bucket(request.headers.get("X-Client-IP") or request.headers.get("CF-Connecting-IP") or request.remote or "unknown")


def address_bucket(address: str) -> str:
	"""IPv6 clients share one key per /64: a single home or mobile network hands out 2^64 addresses, enough to step past
	any per-address window. IPv4 (also IPv4-mapped IPv6) stays per address; anything unparsable is kept as it is."""
	try:
		ip = ipaddress.ip_address(address.strip())
	except ValueError:
		return address
	if isinstance(ip, ipaddress.IPv6Address):
		if ip.ipv4_mapped:
			return str(ip.ipv4_mapped)
		return str(ipaddress.ip_network(f"{ip}/64", strict=False))
	return str(ip)


def reply(body: Contract, status: int = 200) -> web.Response:
	return web.Response(text=body.json(), status=status, content_type="application/json")


def make_app(service: RunService, secret: str) -> web.Application:
	expected = secret.encode()

	@web.middleware
	async def authenticate(request: web.Request, handler) -> web.StreamResponse:
		if not hmac.compare_digest(request.headers.get("X-Bridge-Secret", "").encode("utf-8", "surrogateescape"), expected):
			return web.json_response({"error": "unauthorized"}, status=401)
		return await handler(request)

	async def runs(request: web.Request) -> web.Response:
		try:
			run = RunRequest.parse_raw(await request.read())
		except ValidationError:
			return reply(RunResponse(error="invalid_input"), status=400)
		return reply(await service.request_run(run, client_key(request)))

	async def ask(request: web.Request) -> web.Response:
		"""PRD V2-01: returns `{ runId }` at once; the answer streams through the run's events as `message` chunks."""
		try:
			question = AskApiRequest.parse_raw(await request.read())
		except ValidationError:
			return reply(JobResponse(error="invalid_input"), status=400)
		return reply(await service.request_ask(question, client_key(request)))

	async def duel(request: web.Request) -> web.Response:
		"""PRD V3-01: returns `{ runId }` at once; progress and the result come through the run's events."""
		try:
			pair = DuelApiRequest.parse_raw(await request.read())
		except ValidationError:
			return reply(JobResponse(error="invalid_input"), status=400)
		return reply(await service.request_duel(pair, client_key(request)))

	async def events(request: web.Request) -> web.Response:
		try:
			after = int(request.query.get("after", "-1"))
		except ValueError:
			return web.json_response({"error": "invalid_input"}, status=400)
		page = service.events(request.match_info["runId"], after)
		return web.json_response({"error": "not_found"}, status=404) if page is None else reply(page)

	app = web.Application(client_max_size=MAX_BODY_BYTES, middlewares=[authenticate])
	app.add_routes([web.post("/bridge/runs", runs), web.post("/bridge/ask", ask), web.post("/bridge/duel", duel), web.get("/bridge/runs/{runId}/events", events)])
	return app


class Bridge:
	"""Binds the port up front so a taken port stops the process; uAgents swallows startup handler errors."""

	def __init__(self, service: RunService, secret: str, port: int):
		self.app = make_app(service, secret)
		self.sock = socket.create_server((HOST, port))
		self.runner: web.AppRunner | None = None

	async def start(self) -> None:
		self.runner = web.AppRunner(self.app, access_log=None)
		await self.runner.setup()
		await web.SockSite(self.runner, self.sock).start()
		host, port = self.sock.getsockname()[:2]
		LOGGER.info(f"bridge listening on http://{host}:{port}")

	async def stop(self) -> None:
		if self.runner:
			await self.runner.cleanup()
		self.sock.close()
