import json
import os
import time
from collections.abc import Callable
from pathlib import Path
from urllib.parse import quote
from uuid import uuid4

from repocrew.models import Analysis, Lang, RepoRef, RepoSnapshot

HEAD_TTL_SEC = 600
LANGS: tuple[Lang, ...] = ("en", "zh", "ja", "ko")


def repo_key(repo: RepoRef) -> str:
	return f"{repo.owner.lower()}/{repo.name.lower()}"


def analysis_key(repo: RepoRef, sha: str, lang: Lang) -> str:
	return f"analysis:{repo_key(repo)}@{sha}:{lang}"


class Cache:
	def __init__(self, root: Path, clock: Callable[[], float] = time.time):
		self.root = root
		self.clock = clock
		root.mkdir(parents=True, exist_ok=True)

	def path(self, key: str) -> Path:
		return self.root / f"{quote(key, safe='')}.json"

	def _read(self, key: str):
		path = self.path(key)
		return json.loads(path.read_text()) if path.is_file() else None

	def _write(self, key: str, value) -> None:
		path = self.path(key)
		temporary = path.with_name(f".{path.name}.{uuid4().hex}.tmp")
		temporary.write_text(json.dumps(value, ensure_ascii=False))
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

	def put_analysis(self, analysis: Analysis, fills_audit: bool = False) -> bool:
		repo, sha, lang = analysis.repo, analysis.repo.commitSha, analysis.lang
		key = analysis_key(repo, sha, lang)
		existing = self.get_analysis(repo, sha, lang)
		if existing is not None and not (fills_audit and existing.audit is None and analysis.audit is not None):
			return False
		self._write(key, json.loads(analysis.json()))
		structure = f"structure:{repo_key(repo)}@{sha}"
		if not self.path(structure).is_file():
			self._write(structure, analysis.baseLang)
		self._write(f"latest:{repo_key(repo)}:{lang}", key)
		return True
