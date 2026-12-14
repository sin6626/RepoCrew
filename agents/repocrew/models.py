import json
from typing import Literal
from uuid import UUID

from pydantic.v1 import root_validator
from uagents import Model
from uagents_core.envelope import Envelope
from uagents_core.identity import Identity

Lang = Literal["zh", "en", "ja", "ko"]
StageName = Literal["scout", "architect", "auditor"]
Provider = Literal["asi-one", "fallback"]
ErrorCode = Literal[
	"invalid_input",
	"repo_not_found",
	"repo_empty",
	"repo_no_code",
	"github_rate_limited",
	"github_unavailable",
	"backend_unavailable",
	"agent_timeout",
	"llm_unavailable",
	"llm_invalid_output",
	"client_rate_limited",
]

MAX_AGENT_MESSAGE_BYTES = 256 * 1024
MAX_EXCERPT_FILES = 25
MAX_EXCERPT_LINES = 150
MAX_EXCERPT_JSON_BYTES = 8 * 1024
MAX_EXCERPTS_TOTAL_JSON_BYTES = 80 * 1024
MAX_CITABLE_PATHS = 600
MAX_CITABLE_PATHS_JSON_BYTES = 32 * 1024
MAX_TREE_SUMMARY_JSON_BYTES = 16 * 1024


class Contract(Model):
	class Config:
		allow_population_by_field_name = True
		smart_union = True

	def dict(self, **kwargs):
		kwargs.setdefault("by_alias", True)
		return super().dict(**kwargs)

	def json(self, **kwargs):
		kwargs.setdefault("by_alias", True)
		return super().json(**kwargs)


class RepoRef(Contract):
	owner: str
	name: str


class RepoMeta(RepoRef):
	fullName: str
	commitSha: str
	defaultBranch: str
	description: str | None = None
	stars: int


class Excerpt(Contract):
	path: str
	startLine: int
	endLine: int
	content: str
	reason: Literal["manifest", "readme", "entry", "config", "core"]


class Coverage(Contract):
	totalFiles: int
	keptFiles: int
	excerptFiles: int
	treeTruncated: bool


class GithubUsage(Contract):
	restCalls: int
	rateLimitRemaining: int | None = None


class RepoSnapshot(Contract):
	repo: RepoMeta
	languages: dict[str, int]
	citablePaths: list[str]
	treeSummary: str
	excerpts: list[Excerpt]
	coverage: Coverage
	fetchedAt: str
	github: GithubUsage


class ScoutSummary(Contract):
	repo: RepoMeta
	languages: dict[str, int]
	coverage: Coverage
	fetchedAt: str


class FileRef(Contract):
	path: str
	startLine: int | None = None
	endLine: int | None = None


class GraphNode(Contract):
	id: str
	kind: Literal["entry", "ui", "api", "service", "data", "worker", "config", "external"]
	label: str
	summary: str
	files: list[FileRef]


class GraphEdge(Contract):
	id: str
	source: str
	target: str
	kind: Literal["calls", "reads", "writes", "emits", "imports", "renders"]
	label: str
	evidence: list[FileRef]

	class Config:
		fields = {"source": "from", "target": "to"}


class TourStep(Contract):
	index: Literal[1, 2, 3, 4, 5]
	title: str
	narration: str
	focusNodeIds: list[str]
	focusEdgeIds: list[str]


class ArchitectureMap(Contract):
	headline: str
	nodes: list[GraphNode]
	edges: list[GraphEdge]
	tour: list[TourStep]


class Finding(Contract):
	id: str
	type: Literal["highlight", "risk"]
	category: Literal["coupling", "security", "maintainability", "performance", "testing", "structure"]
	severity: Literal["low", "medium", "high"] | None = None
	nodeIds: list[str] = []
	title: str
	detail: str
	evidence: list[FileRef]

	@root_validator(skip_on_failure=True)
	def _risk_needs_severity(cls, values):
		if values["type"] == "risk" and values["severity"] is None:
			raise ValueError("a risk finding needs a severity")
		return values


class AuditReport(Contract):
	headline: str
	findings: list[Finding]


class StageRecord(Contract):
	stage: StageName
	agentAddress: str
	status: Literal["done", "failed", "timeout", "skipped"]
	startedAt: str
	durationMs: int
	model: str | None = None
	provider: Provider | None = None
	error: ErrorCode | None = None


class Analysis(Contract):
	runId: str
	status: Literal["done", "partial"]
	repo: RepoMeta
	lang: Lang
	baseLang: Lang
	scout: ScoutSummary
	map: ArchitectureMap
	audit: AuditReport | None = None
	excerpts: list[Excerpt]
	stages: list[StageRecord]
	createdAt: str

	@root_validator(skip_on_failure=True)
	def _partial_means_no_audit(cls, values):
		if (values["status"] == "partial") != (values["audit"] is None):
			raise ValueError("status is partial exactly when audit is null")
		return values


class AskAnswer(Contract):
	"""The validated answer of a follow-up question (PRD V2-01), on the ask run's terminal `run` `done` event."""

	agent: StageName
	nodeId: str | None = None
	text: str
	citations: list[FileRef]
	excerpts: list[Excerpt] = []
	model: str | None = None
	provider: Provider | None = None


class DuelVerdict(Contract):
	summary: str
	evidenceA: list[FileRef]
	evidenceB: list[FileRef]


class DuelMetrics(Contract):
	"""PRD V3-01, computed from one ArchitectureMap by code only (agents/repocrew/duel.py and web/src/lib/duel.ts)."""

	nodeCount: int
	edgeCount: int
	couplingRatio: float
	maxInDegree: int
	maxOutDegree: int
	cycleCount: int


class DuelResult(Contract):
	"""A Repo Duel (PRD V3-01), on the duel run's terminal `run` `done` event. `partial` means no verdict."""

	runId: str
	status: Literal["done", "partial"]
	lang: Lang
	repoA: Analysis
	repoB: Analysis
	metricsA: DuelMetrics
	metricsB: DuelMetrics
	verdict: DuelVerdict | None = None
	# Auditor's comparison call: model, provider, duration, and the error when the verdict is missing.
	stage: StageRecord | None = None
	# Seconds until a verdict may be asked again, set only when a limit refused it (`stage.error` is client_rate_limited).
	retryAfterSec: int | None = None
	createdAt: str

	@root_validator(skip_on_failure=True)
	def _partial_means_no_verdict(cls, values):
		if (values["status"] == "partial") != (values["verdict"] is None):
			raise ValueError("status is partial exactly when verdict is null")
		return values


class StageEvent(Contract):
	runId: str
	seq: int
	stage: StageName | Literal["run"]
	agentAddress: str
	status: Literal["started", "message", "done", "failed", "timeout", "skipped"]
	line: str | None = None
	elapsedMs: int
	model: str | None = None
	error: ErrorCode | None = None
	result: ScoutSummary | ArchitectureMap | AuditReport | None = None
	runStatus: Literal["done", "partial", "failed"] | None = None
	analysis: Analysis | None = None
	answer: AskAnswer | None = None
	duel: DuelResult | None = None


class ScoutRequest(Contract):
	runId: str
	repo: RepoRef
	sha: str
	lang: Lang


class ScoutResponse(Contract):
	runId: str
	snapshot: RepoSnapshot | None = None
	error: ErrorCode | None = None
	lines: list[str]


class ArchitectRequest(Contract):
	runId: str
	snapshot: RepoSnapshot
	lang: Lang


class ArchitectResponse(Contract):
	runId: str
	map: ArchitectureMap | None = None
	error: ErrorCode | None = None
	model: str
	provider: Provider


class AuditRequest(Contract):
	runId: str
	snapshot: RepoSnapshot
	lang: Lang


class AuditResponse(Contract):
	runId: str
	audit: AuditReport | None = None
	error: ErrorCode | None = None
	model: str
	provider: Provider


class LocalizeRequest(Contract):
	runId: str
	target: Literal["map", "audit"]
	fromLang: Lang
	lang: Lang
	texts: dict[str, str]


class LocalizeResponse(Contract):
	runId: str
	texts: dict[str, str] | None = None
	error: ErrorCode | None = None
	model: str
	provider: Provider


class AskTurn(Contract):
	q: str
	a: str


class AskRequest(Contract):
	runId: str
	repo: RepoRef
	sha: str
	lang: Lang
	agent: StageName
	nodeId: str | None = None
	question: str
	history: list[AskTurn]
	# Pull cursor: the specialist answers with everything after this chunk seq, so a retried pull never loses text.
	after: int = -1


class AskChunk(Contract):
	runId: str
	seq: int
	text: str
	done: bool
	error: ErrorCode | None = None
	# Set on the last chunk only: checked citations and the files Scout read just for this answer.
	citations: list[FileRef] = []
	excerpts: list[Excerpt] = []
	model: str | None = None
	provider: Provider | None = None


class DuelRequest(Contract):
	runId: str
	mapA: ArchitectureMap
	# None when that repository's analysis is partial: the map alone still backs a comparison.
	auditA: AuditReport | None = None
	mapB: ArchitectureMap
	auditB: AuditReport | None = None
	lang: Lang


class DuelResponse(Contract):
	runId: str
	verdict: DuelVerdict | None = None
	error: ErrorCode | None = None
	model: str
	provider: Provider


class RunRequest(Contract):
	repo: str
	lang: Lang
	force: bool | None = None
	sha: str | None = None
	retry: Literal["auditor"] | None = None


class RunResponse(Contract):
	analysis: Analysis | None = None
	runId: str | None = None
	stale: bool | None = None
	error: ErrorCode | None = None
	retryAfterSec: int | None = None


class EventsResponse(Contract):
	events: list[StageEvent]
	done: bool


class AskApiRequest(Contract):
	repo: str
	sha: str
	lang: Lang
	agent: StageName
	nodeId: str | None = None
	question: str
	history: list[AskTurn]


class DuelApiRequest(Contract):
	a: str
	b: str
	lang: Lang


class JobResponse(Contract):
	runId: str | None = None
	error: ErrorCode | None = None
	retryAfterSec: int | None = None


CONTRACT_MODELS: tuple[type[Contract], ...] = (
	RepoRef,
	RepoMeta,
	Excerpt,
	Coverage,
	GithubUsage,
	RepoSnapshot,
	ScoutSummary,
	FileRef,
	GraphNode,
	GraphEdge,
	TourStep,
	ArchitectureMap,
	Finding,
	AuditReport,
	StageRecord,
	Analysis,
	AskAnswer,
	DuelVerdict,
	DuelMetrics,
	DuelResult,
	StageEvent,
	ScoutRequest,
	ScoutResponse,
	ArchitectRequest,
	ArchitectResponse,
	AuditRequest,
	AuditResponse,
	LocalizeRequest,
	LocalizeResponse,
	AskTurn,
	AskRequest,
	AskChunk,
	DuelRequest,
	DuelResponse,
	RunRequest,
	RunResponse,
	EventsResponse,
	AskApiRequest,
	DuelApiRequest,
	JobResponse,
)


def json_bytes(value: object) -> int:
	return len(json.dumps(value).encode())


def envelope_bytes(message: Model, sender: Identity, target: str) -> int:
	envelope = Envelope(
		version=1,
		sender=sender.address,
		target=target,
		session=UUID("00000000-0000-4000-8000-000000000000"),
		schema_digest=Model.build_schema_digest(message),
		expires=2**31,
	)
	envelope.encode_payload(message.model_dump_json())
	envelope.sign(sender)
	return len(envelope.model_dump_json().encode())
