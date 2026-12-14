import math
import time
from collections import deque
from collections.abc import Callable
from datetime import datetime, timedelta, timezone

WINDOW_SEC = 600
COLD_STARTS_PER_CLIENT = 5
FORCE_RUNS_PER_CLIENT = 3
CHAT_COLD_STARTS_PER_SENDER = 5
QUESTIONS_PER_CLIENT = 20
# Repo Duel verdicts that need an LLM call (PRD 8.7 has no duel number; a cached verdict counts against nothing).
DUELS_PER_CLIENT = 10
# Repo Duel requests of any kind: enough to switch language, swap sides and reload, while capping the run logs a
# client can leave in memory (each holds both analyses for 10 minutes).
DUEL_REQUESTS_PER_CLIENT = 45
MAX_CONCURRENT_DUELS = 4
# Follow-up answers in flight at once (PRD 8.7 has no number; this only protects the LLM budget from bursts).
MAX_CONCURRENT_ASKS = 8
MAX_CONCURRENT_COLD_STARTS = 4
DAILY_LLM_CALLS = 1500
CONCURRENCY_RETRY_AFTER_SEC = 15
CHAT_CLIENT_PREFIX = "chat:"


class SlidingWindow:
	def __init__(self, limit: int, window_sec: float, clock: Callable[[], float]):
		self.limit = limit
		self.window_sec = window_sec
		self.clock = clock
		self.hits: dict[str, deque[float]] = {}

	def acquire(self, key: str) -> int | None:
		now = self.clock()
		hits = self.hits.setdefault(key, deque())
		while hits and now - hits[0] >= self.window_sec:
			hits.popleft()
		if len(hits) >= self.limit:
			return max(1, math.ceil(hits[0] + self.window_sec - now))
		hits.append(now)
		return None


class DailyBudget:
	def __init__(self, limit: int, clock: Callable[[], float]):
		self.limit = limit
		self.clock = clock
		self.day = ""
		self.spent = 0

	def _today(self) -> datetime:
		return datetime.fromtimestamp(self.clock(), timezone.utc)

	def _roll(self) -> None:
		day = self._today().date().isoformat()
		if day != self.day:
			self.day, self.spent = day, 0

	def can_spend(self, calls: int) -> bool:
		self._roll()
		return self.spent + calls <= self.limit

	def spend(self, calls: int) -> None:
		self._roll()
		self.spent += calls

	def seconds_until_reset(self) -> int:
		now = self._today()
		midnight = datetime.combine(now.date() + timedelta(days=1), datetime.min.time(), timezone.utc)
		return max(1, math.ceil((midnight - now).total_seconds()))


class Limits:
	def __init__(self, clock: Callable[[], float] = time.time):
		self.cold = SlidingWindow(COLD_STARTS_PER_CLIENT, WINDOW_SEC, clock)
		self.force = SlidingWindow(FORCE_RUNS_PER_CLIENT, WINDOW_SEC, clock)
		self.chat = SlidingWindow(CHAT_COLD_STARTS_PER_SENDER, WINDOW_SEC, clock)
		self.questions = SlidingWindow(QUESTIONS_PER_CLIENT, WINDOW_SEC, clock)
		self.duels = SlidingWindow(DUELS_PER_CLIENT, WINDOW_SEC, clock)
		self.duel_requests = SlidingWindow(DUEL_REQUESTS_PER_CLIENT, WINDOW_SEC, clock)
		self.llm = DailyBudget(DAILY_LLM_CALLS, clock)
		self.active_cold_starts = 0
		self.active_asks = 0
		self.active_duels = 0

	def admit_cold_start(self, client: str, force: bool, llm_calls: int) -> int | None:
		if self.active_cold_starts >= MAX_CONCURRENT_COLD_STARTS:
			return CONCURRENCY_RETRY_AFTER_SEC
		if not self.llm.can_spend(llm_calls):
			return self.llm.seconds_until_reset()
		window = self.force if force else self.chat if client.startswith(CHAT_CLIENT_PREFIX) else self.cold
		if retry_after := window.acquire(client):
			return retry_after
		self.active_cold_starts += 1
		self.llm.spend(llm_calls)
		return None

	def release_cold_start(self) -> None:
		self.active_cold_starts -= 1

	def admit_question(self, client: str, llm_calls: int) -> int | None:
		"""PRD 8.7: 20 questions per client per 10 minutes, inside the daily LLM budget. Release with `release_question`."""
		if self.active_asks >= MAX_CONCURRENT_ASKS:
			return CONCURRENCY_RETRY_AFTER_SEC
		if not self.llm.can_spend(llm_calls):
			return self.llm.seconds_until_reset()
		if retry_after := self.questions.acquire(client):
			return retry_after
		self.active_asks += 1
		self.llm.spend(llm_calls)
		return None

	def release_question(self) -> None:
		self.active_asks -= 1

	def admit_duel_request(self, client: str) -> int | None:
		return self.duel_requests.acquire(client)

	def admit_duel(self, client: str, llm_calls: int) -> int | None:
		"""One uncached Repo Duel verdict: global concurrency, the daily LLM budget, then the client's window. Release with `release_duel`."""
		if self.active_duels >= MAX_CONCURRENT_DUELS:
			return CONCURRENCY_RETRY_AFTER_SEC
		if not self.llm.can_spend(llm_calls):
			return self.llm.seconds_until_reset()
		if retry_after := self.duels.acquire(client):
			return retry_after
		self.active_duels += 1
		self.llm.spend(llm_calls)
		return None

	def release_duel(self) -> None:
		self.active_duels -= 1

	def admit_llm_work(self, llm_calls: int) -> int | None:
		if not self.llm.can_spend(llm_calls):
			return self.llm.seconds_until_reset()
		self.llm.spend(llm_calls)
		return None
