import hashlib
import json
import logging
import os
import time
from collections.abc import Callable
from pathlib import Path
from urllib.parse import quote
from uuid import uuid4

import httpx

from repocrew.config import Profile
from repocrew.models import Analysis, DuelVerdict, Lang, RepoMeta, RepoRef, RepoSnapshot, StageRecord

HEAD_TTL_SEC = 600
LANGS: tuple[Lang, ...] = ("en", "zh", "ja", "ko")
CF_API = "https://api.cloudflare.com/client/v4"
KV_ENV = ("CF_ACCOUNT_ID", "CF_KV_NAMESPACE_ID", "CF_KV_API_TOKEN")
KV_TIMEOUT_SEC = 10
# A file name, with room for the `.<name>.<uuid>.tmp` of an atomic write, stays far below the usual 255-byte limit.
MAX_FILE_NAME_BYTES = 180
LOGGER = logging.getLogger("repocrew.cache")


def repo_key(repo: RepoRef) -> str:
	return f"{repo.owner.lower()}/{repo.name.lower()}"


def analysis_key(repo: RepoRef, sha: str, lang: Lang) -> str:
	return f"analysis:{repo_key(repo)}@{sha}:{lang}"


def duel_key(a: RepoMeta, b: RepoMeta, lang: Lang) -> str:
	"""Ordered: B against A is its own entry, so a verdict always reads in the order the duel was asked."""
	return f"duel:{repo_key(a)}@{a.commitSha}:vs:{repo_key(b)}@{b.commitSha}:{lang}"


def encode(value) -> str:
	return json.dumps(value, ensure_ascii=False)


class KV:
	"""Edge replica in Cloudflare KV. Only `analysis:` and `latest:` live there (PRD 5.8)."""

	def __init__(self, account_id: str, namespace_id: str, token: str):
		self.base = f"{CF_API}/accounts/{quote(account_id, safe='')}/storage/kv/namespaces/{quote(namespace_id, safe='')}/values/"
		self.client = httpx.AsyncClient(timeout=KV_TIMEOUT_SEC, headers={"Authorization": f"Bearer {token}", "Content-Type": "application/octet-stream"})

	async def put(self, key: str, value: str) -> bool:
		try:
			(await self.client.put(self.base + quote(key, safe=""), content=value.encode())).raise_for_status()
		except httpx.HTTPError as error:
			# The local cache stays authoritative; a KV miss only sends the browser to POST /api/runs.
			LOGGER.warning("Cloudflare KV write of %s failed: %s", key, error)
			return False
		return True

	async def aclose(self) -> None:
		await self.client.aclose()


def kv_from_env(profile: Profile) -> KV | None:
	values = [os.environ.get(name, "").strip() for name in KV_ENV]
	missing = [name for name, value in zip(KV_ENV, values) if not value]
	if not missing:
		return KV(*values)
	if profile == "prod":
		raise RuntimeError(f"{', '.join(missing)} missing: the prod Coordinator refuses to start without Cloudflare KV")
	LOGGER.warning("Cloudflare KV writes skipped in the dev profile: %s not set, results stay in the local cache only", ", ".join(missing))
	return None


class Cache:
	def __init__(self, root: Path, clock: Callable[[], float] = time.time, kv: KV | None = None):
		self.root = root
		self.clock = clock
		self.kv = kv
		root.mkdir(parents=True, exist_ok=True)

	def path(self, key: str) -> Path:
		name = quote(key, safe="")  # ASCII only, so its length is its size in bytes
		if len(name) > MAX_FILE_NAME_BYTES:
			# Two long repository names in one duel key would overflow the file system's name limit (OSError 63).
			name = "sha256-" + hashlib.sha256(key.encode()).hexdigest()
		return self.root / f"{name}.json"

	def _read(self, key: str):
		path = self.path(key)
		return json.loads(path.read_text()) if path.is_file() else None

	def _write(self, key: str, value) -> None:
		path = self.path(key)
		temporary = path.with_name(f".{path.name}.{uuid4().hex}.tmp")
		temporary.write_text(encode(value))
		os.replace(temporary, path)

	def get_head(self, repo: RepoRef) -> str | None:
		path = self.path(f"head:{repo_key(repo)}")
		if not path.is_file() or self.clock() - path.stat().st_mtime > HEAD_TTL_SEC:
			return None
		return json.loads(path.read_text())

	def put_head(self, repo: RepoRef, sha: str) -> None:
		self._write(f"head:{repo_key(repo)}", sha)

	def get_snapshot(self, repo: RepoRef, sha: str) -> RepoSnapshot | None:
		data = self._read(f"snapshot:{repo_key(repo)}@{sha}")
		return RepoSnapshot.parse_obj(data) if data is not None else None

	def put_snapshot(self, snapshot: RepoSnapshot) -> None:
		key = f"snapshot:{repo_key(snapshot.repo)}@{snapshot.repo.commitSha}"
		if not self.path(key).is_file():
			self._write(key, json.loads(snapshot.json()))

	def get_structure(self, repo: RepoRef, sha: str) -> Lang | None:
		return self._read(f"structure:{repo_key(repo)}@{sha}")

	def get_analysis(self, repo: RepoRef, sha: str, lang: Lang) -> Analysis | None:
		data = self._read(analysis_key(repo, sha, lang))
		return Analysis.parse_obj(data) if data is not None else None

	def get_latest(self, repo: RepoRef, lang: Lang) -> Analysis | None:
		key = self._read(f"latest:{repo_key(repo)}:{lang}")
		data = self._read(key) if key else None
		return Analysis.parse_obj(data) if data is not None else None

	def get_any_latest(self, repo: RepoRef, lang: Lang) -> Analysis | None:
		for candidate in (lang, *(other for other in LANGS if other != lang)):
			if analysis := self.get_latest(repo, candidate):
				return analysis
		return None

	async def put_analysis(self, analysis: Analysis, fills_audit: bool = False) -> bool:
		repo, sha, lang = analysis.repo, analysis.repo.commitSha, analysis.lang
		key = analysis_key(repo, sha, lang)
		existing = self.get_analysis(repo, sha, lang)
		if existing is not None and not (fills_audit and existing.audit is None and analysis.audit is not None):
			return False
		value = json.loads(analysis.json())
		self._write(key, value)
		structure = f"structure:{repo_key(repo)}@{sha}"
		if not self.path(structure).is_file():
			self._write(structure, analysis.baseLang)
		latest = f"latest:{repo_key(repo)}:{lang}"
		# `latest:` never moves back: only an analysis of the newest HEAD this Coordinator resolved (whatever its age) moves
		# it, or the first analysis in this language when no HEAD is known. A new language on an older, shared link stays
		# reachable by its sha but leaves the pointer alone.
		head = self._read(f"head:{repo_key(repo)}")
		moves = sha == head or (head is None and not self.path(latest).is_file())
		if moves:
			self._write(latest, key)
		# At most two KV writes per run (free tier: 1000 writes a day). The pointer only moves once its target is there.
		if self.kv and await self.kv.put(key, encode(value)) and moves:
			await self.kv.put(latest, key)
		return True

	def get_duel(self, a: RepoMeta, b: RepoMeta, lang: Lang) -> tuple[DuelVerdict, StageRecord] | None:
		data = self._read(duel_key(a, b, lang))
		return (DuelVerdict.parse_obj(data["verdict"]), StageRecord.parse_obj(data["stage"])) if data is not None else None

	def put_duel(self, a: RepoMeta, b: RepoMeta, lang: Lang, verdict: DuelVerdict, stage: StageRecord) -> None:
		"""Local cache only: KV holds analyses and pointers alone (PRD 5.8). The first verdict for a commit pair stays."""
		key = duel_key(a, b, lang)
		if not self.path(key).is_file():
			self._write(key, {"verdict": json.loads(verdict.json()), "stage": json.loads(stage.json())})
