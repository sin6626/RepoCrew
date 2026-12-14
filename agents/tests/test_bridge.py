import asyncio
import json
import socket

import httpx
import pytest
from aiohttp import test_utils

from repocrew.bridge import MAX_BODY_BYTES, Bridge, address_bucket, bridge_secret, make_app
from repocrew.cache import Cache
from repocrew.coordinator import Orchestrator, RunRegistry, Service
from repocrew.github import GitHub
from repocrew.limits import Limits
from repocrew.models import AskChunk, JobResponse, RunResponse

SECRET = "test-bridge-secret"
AUTH = {"X-Bridge-Secret": SECRET}
ADDRESSES = {name: f"agent1q{name}" for name in ("coordinator", "scout", "architect", "auditor")}
SHA = "49943b5a94413a530761350f04e896f76e8d620e"
# What Cloudflare writes into CF-Connecting-IP on a cross-zone Worker subrequest.
WORKER_IP = "2a06:98c0:3600::103"


class Recorder:
	def __init__(self):
		self.clients: list[str] = []
		self.questions: list = []
		self.duels: list = []

	async def request_run(self, request, client):
		self.clients.append(client)
		return RunResponse(runId="run_recorded")

	async def request_ask(self, request, client):
		self.questions.append((request, client))
		return JobResponse(runId="run_asked")

	async def request_duel(self, request, client):
		self.duels.append((request, client))
		return JobResponse(runId="run_duel")

	def events(self, run_id, after):
		return None


@pytest.fixture
async def service(tmp_path, flask_en):
	cache = Cache(tmp_path / "cache")
	await cache.put_analysis(flask_en)
	github = GitHub(token=None)
	yield Service(cache, github, Orchestrator(None), RunRegistry(ADDRESSES), Limits())
	await github.aclose()


async def client_for(service):
	client = test_utils.TestClient(test_utils.TestServer(make_app(service, SECRET)))
	await client.start_server()
	return client


@pytest.mark.parametrize("headers", [{}, {"X-Bridge-Secret": "wrong"}, {"X-Bridge-Secret": SECRET + "x"}])
async def test_missing_or_wrong_secret_is_401_on_every_route(service, headers):
	client = await client_for(service)
	try:
		assert (await client.post("/bridge/runs", json={"repo": "pallets/flask", "lang": "en"}, headers=headers)).status == 401
		assert (await client.get("/bridge/runs/run_x/events", headers=headers)).status == 401
	finally:
		await client.close()


async def test_undecodable_secret_bytes_are_401_not_500(service):
	client = await client_for(service)
	try:
		reader, writer = await asyncio.open_connection(client.host, client.port)
		writer.write(b"GET /bridge/runs/run_x/events HTTP/1.1\r\nHost: bridge\r\nX-Bridge-Secret: \xff\xfe\r\nConnection: close\r\n\r\n")
		await writer.drain()
		status_line = await reader.readline()
		writer.close()
		await writer.wait_closed()
		assert status_line.split()[1] == b"401"
	finally:
		await client.close()


async def test_body_over_256_kib_is_413(service):
	client = await client_for(service)
	try:
		padding = "x" * MAX_BODY_BYTES
		response = await client.post("/bridge/runs", data=json.dumps({"repo": "pallets/flask", "lang": "en", "pad": padding}), headers=AUTH)
		assert response.status == 413
	finally:
		await client.close()


async def test_runs_returns_the_prd_response_and_rejects_bad_bodies(service, flask_en):
	client = await client_for(service)
	try:
		response = await client.post("/bridge/runs", json={"repo": "https://github.com/pallets/flask", "lang": "en", "sha": SHA}, headers=AUTH)
		body = await response.json()
		assert response.status == 200
		assert set(body) == {"analysis", "runId", "stale", "error", "retryAfterSec"}
		assert body["analysis"]["runId"] == flask_en.runId and body["runId"] is None
		for bad in ("{not json", json.dumps({"repo": "pallets/flask"}), json.dumps({"repo": "pallets/flask", "lang": "fr"})):
			rejected = await client.post("/bridge/runs", data=bad, headers=AUTH)
			assert (rejected.status, (await rejected.json())["error"]) == (400, "invalid_input")
		unknown = await client.post("/bridge/runs", json={"repo": "http://localhost/foo", "lang": "en"}, headers=AUTH)
		assert (unknown.status, (await unknown.json())["error"]) == (200, "invalid_input")
	finally:
		await client.close()


async def test_events_page_after_a_seq_and_report_done(service):
	log = service.registry.create()
	for stage, status in (("run", "started"), ("scout", "started"), ("scout", "done")):
		log.emit(stage, status)
	client = await client_for(service)
	try:
		first = await (await client.get(f"/bridge/runs/{log.run_id}/events", headers=AUTH)).json()
		assert ([e["seq"] for e in first["events"]], first["done"]) == ([0, 1, 2], False)
		log.emit("run", "done", runStatus="done")
		rest = await (await client.get(f"/bridge/runs/{log.run_id}/events?after=1", headers=AUTH)).json()
		assert ([e["seq"] for e in rest["events"]], rest["done"]) == ([2, 3], True)
		empty = await (await client.get(f"/bridge/runs/{log.run_id}/events?after=3", headers=AUTH)).json()
		assert empty == {"events": [], "done": True}
		assert (await client.get(f"/bridge/runs/{log.run_id}/events?after=x", headers=AUTH)).status == 400
		assert (await client.get("/bridge/runs/run_unknown/events", headers=AUTH)).status == 404
	finally:
		await client.close()


async def test_limits_key_on_cf_connecting_ip_and_fall_back_to_the_peer():
	recorder = Recorder()
	client = await client_for(recorder)
	try:
		await client.post("/bridge/runs", json={"repo": "pallets/flask", "lang": "en"}, headers={**AUTH, "CF-Connecting-IP": "203.0.113.7"})
		await client.post("/bridge/runs", json={"repo": "pallets/flask", "lang": "en"}, headers=AUTH)
		await client.post("/bridge/runs", json={"repo": "pallets/flask", "lang": "en"}, headers={**AUTH, "CF-Connecting-IP": WORKER_IP, "X-Client-IP": "198.51.100.4"})
		assert recorder.clients == ["203.0.113.7", "127.0.0.1", "198.51.100.4"]
	finally:
		await client.close()


class ColdStartGate:
	"""Admits like the real Service: one cold-start slot per request, keyed by the bridge's client key."""

	def __init__(self):
		self.limits = Limits()

	async def request_run(self, request, client):
		if retry_after := self.limits.admit_cold_start(client, False, 2):
			return RunResponse(error="client_rate_limited", retryAfterSec=retry_after)
		self.limits.release_cold_start()
		return RunResponse(runId="run_ok")

	def events(self, run_id, after):
		return None


async def test_a_rewritten_cf_connecting_ip_still_gives_each_visitor_their_own_bucket():
	client = await client_for(ColdStartGate())
	try:

		async def cold_start(visitor):
			response = await client.post("/bridge/runs", json={"repo": "pallets/flask", "lang": "en"}, headers={**AUTH, "CF-Connecting-IP": WORKER_IP, "X-Client-IP": visitor})
			return (await response.json())["runId"] is not None

		assert [await cold_start("198.51.100.4") for _ in range(6)] == [True] * 5 + [False]
		assert await cold_start("203.0.113.9"), "another visitor behind the same rewritten CF-Connecting-IP is not limited"
	finally:
		await client.close()


def test_missing_bridge_secret_refuses_to_start(monkeypatch):
	monkeypatch.delenv("BRIDGE_SECRET", raising=False)
	with pytest.raises(RuntimeError, match="BRIDGE_SECRET"):
		bridge_secret()
	monkeypatch.setenv("BRIDGE_SECRET", "  ")
	with pytest.raises(RuntimeError, match="BRIDGE_SECRET"):
		bridge_secret()


async def test_bridge_serves_on_loopback_and_a_taken_port_fails_fast():
	with socket.socket() as probe:
		probe.bind(("127.0.0.1", 0))
		port = probe.getsockname()[1]
	bridge = Bridge(Recorder(), SECRET, port)
	await bridge.start()
	try:
		with pytest.raises(OSError):
			Bridge(Recorder(), SECRET, port)
		async with httpx.AsyncClient() as http:
			response = await http.post(f"http://127.0.0.1:{port}/bridge/runs", json={"repo": "pallets/flask", "lang": "en"}, headers=AUTH)
		assert response.json()["runId"] == "run_recorded"
	finally:
		await bridge.stop()


ASK = {"repo": "pallets/flask", "sha": SHA, "lang": "en", "agent": "architect", "question": "Why?", "history": []}


async def test_ask_route_needs_the_secret_bounds_the_body_and_checks_the_agent():
	recorder = Recorder()
	client = await client_for(recorder)
	try:
		assert (await client.post("/bridge/ask", json=ASK)).status == 401
		assert (await client.post("/bridge/ask", json=ASK, headers={"X-Bridge-Secret": "wrong"})).status == 401
		big = await client.post("/bridge/ask", data=json.dumps({**ASK, "question": "x" * MAX_BODY_BYTES}), headers=AUTH)
		assert big.status == 413
		for bad in ({**ASK, "agent": "coordinator"}, {**ASK, "lang": "fr"}, {k: v for k, v in ASK.items() if k != "question"}):
			rejected = await client.post("/bridge/ask", json=bad, headers=AUTH)
			assert (rejected.status, (await rejected.json())["error"]) == (400, "invalid_input")
		assert recorder.questions == []
		accepted = await client.post("/bridge/ask", json=ASK, headers={**AUTH, "CF-Connecting-IP": WORKER_IP, "X-Client-IP": "198.51.100.4"})
		assert (accepted.status, (await accepted.json())["runId"]) == (200, "run_asked")
		(request, key), = recorder.questions
		assert key == "198.51.100.4" and request.agent == "architect"
	finally:
		await client.close()


async def test_ask_route_answers_through_the_real_service(service, flask_snapshot):
	service.cache.put_snapshot(flask_snapshot)

	async def finished(stage, message, response_type):
		return AskChunk(runId=message.runId, seq=0, text="See `src/flask/app.py`.", done=True)

	service.asks.request = finished
	client = await client_for(service)
	try:
		unknown = await client.post("/bridge/ask", json={**ASK, "sha": "deadbeef" * 5}, headers=AUTH)
		assert (unknown.status, (await unknown.json())["error"]) == (200, "invalid_input")
		limited = None
		for _ in range(21):
			limited = await (await client.post("/bridge/ask", json={**ASK, "agent": "scout"}, headers={**AUTH, "X-Client-IP": "203.0.113.5"})).json()
		assert limited["error"] == "client_rate_limited" and limited["retryAfterSec"] > 0
	finally:
		await client.close()
		await service.drain()


DUEL = {"a": "pallets/flask", "b": "honojs/hono", "lang": "ja"}


async def test_duel_route_needs_the_secret_bounds_the_body_and_checks_the_pair():
	recorder = Recorder()
	client = await client_for(recorder)
	try:
		assert (await client.post("/bridge/duel", json=DUEL)).status == 401
		assert (await client.post("/bridge/duel", json=DUEL, headers={"X-Bridge-Secret": "wrong"})).status == 401
		big = await client.post("/bridge/duel", data=json.dumps({**DUEL, "a": "x" * MAX_BODY_BYTES}), headers=AUTH)
		assert big.status == 413
		for bad in ({**DUEL, "lang": "fr"}, {"a": "pallets/flask", "lang": "en"}, "{not json"):
			rejected = await client.post("/bridge/duel", **({"data": bad} if isinstance(bad, str) else {"json": bad}), headers=AUTH)
			assert (rejected.status, (await rejected.json())["error"]) == (400, "invalid_input")
		assert recorder.duels == []
		accepted = await client.post("/bridge/duel", json=DUEL, headers={**AUTH, "CF-Connecting-IP": WORKER_IP, "X-Client-IP": "198.51.100.4"})
		assert (accepted.status, (await accepted.json())["runId"]) == (200, "run_duel")
		(request, key), = recorder.duels
		assert key == "198.51.100.4" and (request.a, request.b, request.lang) == ("pallets/flask", "honojs/hono", "ja")
	finally:
		await client.close()


async def test_duel_route_reaches_the_real_service(service):
	client = await client_for(service)
	try:
		same = await client.post("/bridge/duel", json={"a": "pallets/flask", "b": "https://github.com/Pallets/Flask", "lang": "en"}, headers=AUTH)
		assert (same.status, (await same.json())["error"]) == (200, "invalid_input")
	finally:
		await client.close()
		await service.drain()



def test_ipv6_clients_share_one_bucket_per_64():
	assert address_bucket("2001:db8:1:2:aaaa::1") == address_bucket("2001:db8:1:2:ffff:ffff:ffff:ffff") == "2001:db8:1:2::/64"
	assert address_bucket("2001:db8:1:3::1") == "2001:db8:1:3::/64"
	assert address_bucket("198.51.100.4") == "198.51.100.4"
	assert address_bucket("::ffff:198.51.100.4") == "198.51.100.4"
	assert address_bucket("unknown") == "unknown" and address_bucket("not-an-ip") == "not-an-ip"


async def test_one_ipv6_network_rotating_addresses_stays_in_one_window():
	recorder = Recorder()
	client = await client_for(recorder)
	try:
		for host in ("1", "2", "ffff:ffff:ffff:ffff"):
			await client.post("/bridge/duel", json=DUEL, headers={**AUTH, "CF-Connecting-IP": WORKER_IP, "X-Client-IP": f"2001:db8:aa:bb::{host}" if ":" not in host else f"2001:db8:aa:bb:{host}"})
		assert {key for _, key in recorder.duels} == {"2001:db8:aa:bb::/64"}
	finally:
		await client.close()
