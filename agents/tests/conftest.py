import asyncio
import time
from pathlib import Path

import pytest

from repocrew.cache import Cache
from repocrew.coordinator import Orchestrator, RunRegistry, Service
from repocrew.github import GitHub
from repocrew.limits import Limits
from fake_llm import DUEL_SUMMARIES
from repocrew.models import Analysis, ArchitectResponse, AuditResponse, DuelResponse, DuelVerdict, LocalizeResponse, RepoSnapshot, ScoutResponse
from repocrew.validate import localized_texts

FIXTURES = Path(__file__).resolve().parents[2] / "shared" / "fixtures"


@pytest.fixture
def flask_snapshot() -> RepoSnapshot:
	return RepoSnapshot.parse_file(FIXTURES / "snapshot.flask.json")


@pytest.fixture
def flask_en() -> Analysis:
	return Analysis.parse_file(FIXTURES / "analysis.flask.en.json")


@pytest.fixture
def small_snapshot() -> RepoSnapshot:
	return RepoSnapshot.parse_file(FIXTURES / "snapshot.escape-string-regexp.json")


@pytest.fixture
def small_analysis() -> Analysis:
	return Analysis.parse_file(FIXTURES / "analysis.escape-string-regexp.en.json")


@pytest.fixture
def flask_analysis():
	return lambda lang: Analysis.parse_file(FIXTURES / f"analysis.flask.{lang}.json")


ADDRESSES = {name: f"agent1q{name}" for name in ("coordinator", "scout", "architect", "auditor")}
FAST = {"scout": 0.3, "architect": 0.4, "auditor": 0.3}


class Specialists:
	def __init__(self, snapshot, analyses, audit=None):
		self.snapshot = snapshot
		self.analyses = analyses
		self.audit = audit or analyses["en"].audit
		self.calls: dict[str, int] = {}
		self.gate: asyncio.Event | None = None
		self.hang: set[str] = set()
		self.explode = False
		self.slow: dict[str, float] = {}
		# Repo Duel: replaces Auditor's default verdict (the first file of each map); may hang or answer anything.
		self.duel = None
		self.scout_errors: dict[str, str] = {}

	async def __call__(self, stage, message, response_type):
		self.calls[stage] = self.calls.get(stage, 0) + 1
		if self.explode:
			raise RuntimeError("specialist bug")
		if self.gate is not None:
			await self.gate.wait()
		if stage in self.hang:
			await asyncio.Event().wait()
		await asyncio.sleep(self.slow.get(stage, 0.01))
		if response_type is DuelResponse:
			if self.duel is not None:
				return await self.duel(message)
			verdict = DuelVerdict(summary=DUEL_SUMMARIES[message.lang], evidenceA=[message.mapA.nodes[0].files[0]], evidenceB=[message.mapB.nodes[0].files[0]])
			return DuelResponse(runId=message.runId, verdict=verdict, model="asi1-mini", provider="asi-one")
		if response_type is ScoutResponse and message.repo.name in self.scout_errors:
			return ScoutResponse(runId=message.runId, error=self.scout_errors[message.repo.name], lines=[])
		if response_type is ScoutResponse:
			repo = self.snapshot.repo.copy(update={"owner": message.repo.owner, "name": message.repo.name, "fullName": f"{message.repo.owner}/{message.repo.name}", "commitSha": message.sha})
			return ScoutResponse(runId=message.runId, snapshot=self.snapshot.copy(update={"repo": repo}), lines=["read"])
		if response_type is LocalizeResponse:
			target = self.analyses[message.lang]
			texts = localized_texts(target.map if message.target == "map" else target.audit)
			return LocalizeResponse(runId=message.runId, texts=texts, model="asi1-mini", provider="asi-one")
		if response_type is ArchitectResponse:
			return ArchitectResponse(runId=message.runId, map=self.analyses[message.lang].map, model="asi1-mini", provider="asi-one")
		source = self.audit if message.lang == "en" else self.analyses[message.lang].audit
		audit = source.copy(update={"findings": [f.copy(update={"nodeIds": []}) for f in source.findings]})
		return AuditResponse(runId=message.runId, audit=audit, model="asi1-mini", provider="asi-one")


@pytest.fixture
def analyses(flask_analysis):
	return {lang: flask_analysis(lang) for lang in ("en", "zh", "ja", "ko")}


@pytest.fixture
def clock():
	return [time.time()]


@pytest.fixture
async def world(tmp_path, flask_snapshot, analyses, clock):
	specialists = Specialists(flask_snapshot, analyses)
	github = GitHub(token="ghp_test")
	cache = Cache(tmp_path / "cache", clock=lambda: clock[0])
	service = Service(cache, github, Orchestrator(specialists, FAST), RunRegistry(ADDRESSES), Limits(clock=lambda: clock[0]))
	yield service, specialists
	await service.drain()
	await github.aclose()


# A single-file Fetch.ai hackathon agent, shaped like tiamojito/pride-prejudice-agent: a README and one agent.py.
AGENT_SOURCE = """from uagents import Agent, Context, Model


class Quote(Model):
	text: str


agent = Agent(name="pride-prejudice", seed="example seed phrase")

QUOTES = [
	"It is a truth universally acknowledged.",
	"I could easily forgive his pride, if he had not mortified mine.",
]


def pick(index: int) -> str:
	return QUOTES[index % len(QUOTES)]


@agent.on_interval(period=10.0)
async def announce(ctx: Context):
	ctx.logger.info(pick(0))


@agent.on_message(model=Quote)
async def reply(ctx: Context, sender: str, message: Quote):
	await ctx.send(sender, Quote(text=pick(len(message.text))))


if __name__ == "__main__":
	agent.run()
"""
AGENT_README = "# Pride and Prejudice agent\\n\\nA Fetch.ai uAgent that answers with quotes.\\n"


@pytest.fixture
def tiny_snapshot(small_snapshot) -> RepoSnapshot:
	from repocrew.models import Coverage, Excerpt

	lines = AGENT_SOURCE.count("\n")
	excerpts = [
		Excerpt(path="README.md", startLine=1, endLine=3, content=AGENT_README.rstrip("\n"), reason="readme"),
		Excerpt(path="agent.py", startLine=1, endLine=lines, content=AGENT_SOURCE.rstrip("\n"), reason="core"),
	]
	repo = small_snapshot.repo.copy(update={"owner": "tiamojito", "name": "pride-prejudice-agent", "fullName": "tiamojito/pride-prejudice-agent"})
	return small_snapshot.copy(update={"repo": repo, "languages": {"Python": len(AGENT_SOURCE)}, "citablePaths": ["README.md", "agent.py"], "treeSummary": "README.md\nagent.py", "excerpts": excerpts, "coverage": Coverage(totalFiles=2, keptFiles=2, excerptFiles=2, treeTruncated=False)})


def tiny_map(modules: int = 3, edges: int | None = None):
	"""`modules` nodes that split agent.py by real line ranges, chained by `edges` connections, and a 5-step tour."""
	from repocrew.models import ArchitectureMap, FileRef, GraphEdge, GraphNode, TourStep

	ranges = [(1, 6), (9, 15), (18, 20), (23, 29), (32, 33)]
	ids = ["messages", "agent-setup", "quotes", "handlers", "entry"][:modules]
	nodes = [GraphNode(id=node_id, kind="service", label=node_id, summary=f"The {node_id} part of agent.py.", files=[FileRef(path="agent.py", startLine=start, endLine=end)]) for node_id, (start, end) in zip(ids, ranges)]
	edges = modules - 1 if edges is None else edges
	links = [GraphEdge(id=f"e{i + 1}", source=ids[i], target=ids[i + 1], kind="calls", label="uses", evidence=[FileRef(path="agent.py")]) for i in range(edges)]
	tour = [TourStep(index=i, title=f"Step {i}", narration="Read this part of the agent.", focusNodeIds=[ids[(i - 1) % modules]], focusEdgeIds=[]) for i in range(1, 6)]
	return ArchitectureMap(headline="A single-file Fetch.ai agent that answers with quotes.", nodes=nodes, edges=links, tour=tour)
