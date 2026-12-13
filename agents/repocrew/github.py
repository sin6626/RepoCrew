import re
import time
from dataclasses import dataclass
from urllib.parse import quote

import httpx

from repocrew.models import ErrorCode, RepoRef

API_HOST = "api.github.com"
RAW_HOST = "raw.githubusercontent.com"
ALLOWED_HOSTS = frozenset({API_HOST, RAW_HOST})
MAX_REDIRECTS = 2
MAX_FILE_BYTES = 512 * 1024
RATE_LIMIT_FLOOR = 50
ANONYMOUS_RATE_LIMIT_FLOOR = 5
DEFAULT_RETRY_AFTER_SEC = 60

_OWNER = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$")
_NAME = re.compile(r"^[A-Za-z0-9._-]{1,100}$")
# V1-01 input forms: https://github.com/o/r, github.com/o/r, o/r and .../tree/<ref>; the protocol only counts before github.com.
REPO_INPUT = re.compile(
	r"(?:(?:https?://)?(?:www\.)?github\.com/)?(?P<owner>[A-Za-z0-9][A-Za-z0-9-]{0,38})/(?P<name>[A-Za-z0-9._-]{1,100}?)(?:\.git)?(?:/tree/\S+)?/?"
)


class GithubError(Exception):
	def __init__(self, code: ErrorCode, detail: str, retry_after_sec: int | None = None):
		super().__init__(f"{code}: {detail}")
		self.code = code
		self.retry_after_sec = retry_after_sec


@dataclass
class Usage:
	rest_calls: int = 0
	rate_limit_remaining: int | None = None


@dataclass(frozen=True)
class RepoMetaData:
	full_name: str
	default_branch: str
	description: str | None
	stars: int


@dataclass(frozen=True)
class TreeEntry:
	path: str
	size: int


@dataclass(frozen=True)
class Tree:
	entries: list[TreeEntry]
	truncated: bool


def check_repo(repo: RepoRef) -> None:
	if not _OWNER.match(repo.owner) or not _NAME.match(repo.name) or repo.name in {".", ".."}:
		raise GithubError("invalid_input", f"not a GitHub repository: {repo.owner}/{repo.name}")


def parse_repo(text: str) -> RepoRef | None:
	match = REPO_INPUT.fullmatch(text.strip())
	if match is None:
		return None
	repo = RepoRef(owner=match["owner"].lower(), name=match["name"].lower())
	try:
		check_repo(repo)
	except GithubError:
		return None
	return repo


def quote_path(path: str) -> str:
	return "/".join(quote(segment, safe="") for segment in path.split("/"))


def require_safe_url(url: httpx.URL) -> None:
	if url.scheme != "https" or url.host not in ALLOWED_HOSTS:
		raise ValueError(f"refusing to fetch {url}: only https://{API_HOST} and https://{RAW_HOST} are allowed")


class GitHub:
	def __init__(self, token: str | None, transport: httpx.AsyncBaseTransport | None = None):
		self.token = token or None
		headers = {
			"Accept": "application/vnd.github+json",
			"X-GitHub-Api-Version": "2022-11-28",
			"User-Agent": "RepoCrew",
		}
		if self.token:
			headers["Authorization"] = f"Bearer {self.token}"
		self.client = httpx.AsyncClient(
			headers=headers,
			timeout=httpx.Timeout(8.0, connect=4.0),
			follow_redirects=False,
			transport=transport,
		)
		self.rate_limit_floor = RATE_LIMIT_FLOOR if self.token else ANONYMOUS_RATE_LIMIT_FLOOR

	async def aclose(self) -> None:
		await self.client.aclose()

	async def resolve_head(self, repo: RepoRef, usage: Usage) -> str:
		check_repo(repo)
		commit = await self.rest(f"/repos/{quote(repo.owner, safe='')}/{quote(repo.name, safe='')}/commits/HEAD", usage)
		return commit["sha"]

	async def repo_meta(self, repo: RepoRef, usage: Usage) -> RepoMetaData:
		data = await self.rest(f"/repos/{quote(repo.owner, safe='')}/{quote(repo.name, safe='')}", usage)
		return RepoMetaData(
			full_name=data["full_name"],
			default_branch=data["default_branch"],
			description=data.get("description"),
			stars=data.get("stargazers_count", 0),
		)

	async def languages(self, repo: RepoRef, usage: Usage) -> dict[str, int]:
		return await self.rest(f"/repos/{quote(repo.owner, safe='')}/{quote(repo.name, safe='')}/languages", usage)

	async def tree(self, repo: RepoRef, sha: str, usage: Usage) -> Tree:
		data = await self.rest(
			f"/repos/{quote(repo.owner, safe='')}/{quote(repo.name, safe='')}/git/trees/{quote(sha, safe='')}",
			usage,
			params={"recursive": "1"},
		)
		entries = [TreeEntry(path=item["path"], size=item.get("size", 0)) for item in data["tree"] if item["type"] == "blob"]
		return Tree(entries=entries, truncated=bool(data.get("truncated")))

	async def rest(self, path: str, usage: Usage, params: dict | None = None) -> dict:
		url = httpx.URL(f"https://{API_HOST}{path}", params=params)
		usage.rest_calls += 1
		response = await self._send(url)
		remaining = response.headers.get("x-ratelimit-remaining")
		if remaining is not None:
			value = int(remaining)
			usage.rate_limit_remaining = value if usage.rate_limit_remaining is None else min(usage.rate_limit_remaining, value)
		if response.status_code != 200:
			raise _error_for(response)
		if usage.rate_limit_remaining is not None and usage.rate_limit_remaining < self.rate_limit_floor:
			raise GithubError(
				"github_rate_limited",
				f"only {usage.rate_limit_remaining} GitHub API calls left this hour",
				_retry_after(response),
			)
		return response.json()

	async def raw(self, repo: RepoRef, sha: str, path: str, prefix_bytes: int | None = None) -> bytes | None:
		url = httpx.URL(f"https://{RAW_HOST}/{quote(repo.owner, safe='')}/{quote(repo.name, safe='')}/{quote(sha, safe='')}/{quote_path(path)}")
		for _ in range(MAX_REDIRECTS + 1):
			require_safe_url(url)
			headers = {"Range": f"bytes=0-{prefix_bytes - 1}"} if prefix_bytes else None
			try:
				async with self.client.stream("GET", url, headers=headers) as response:
					if response.is_redirect:
						url = _redirect_target(response, url)
						continue
					if response.status_code == 429 or _is_rate_limited(response):
						raise _error_for(response)
					if response.status_code not in (200, 206):
						return None
					body = bytearray()
					async for chunk in response.aiter_bytes():
						body += chunk
						if prefix_bytes is not None and len(body) >= prefix_bytes:
							return bytes(body[:prefix_bytes])
						if len(body) > MAX_FILE_BYTES:
							return None
					return bytes(body)
			except httpx.TransportError as exc:
				raise GithubError("github_unavailable", f"cannot reach {RAW_HOST}: {type(exc).__name__}") from exc
		raise GithubError("github_unavailable", f"more than {MAX_REDIRECTS} redirects for {path}")

	async def _send(self, url: httpx.URL) -> httpx.Response:
		for _ in range(MAX_REDIRECTS + 1):
			require_safe_url(url)
			try:
				response = await self.client.get(url)
			except httpx.TransportError as exc:
				raise GithubError("github_unavailable", f"cannot reach {url.host}: {type(exc).__name__}") from exc
			if not response.is_redirect:
				return response
			url = _redirect_target(response, url)
		raise GithubError("github_unavailable", f"more than {MAX_REDIRECTS} redirects for {url.path}")


def _redirect_target(response: httpx.Response, current: httpx.URL) -> httpx.URL:
	target = current.join(response.headers.get("location", ""))
	if target.host != current.host or target.scheme != "https":
		raise GithubError("github_unavailable", f"GitHub redirected off {current.host} to {target.host}")
	return target


def _is_rate_limited(response: httpx.Response) -> bool:
	return response.headers.get("x-ratelimit-remaining") == "0" or "retry-after" in response.headers


def _retry_after(response: httpx.Response) -> int:
	if retry_after := response.headers.get("retry-after"):
		return max(1, int(retry_after))
	if reset := response.headers.get("x-ratelimit-reset"):
		return max(1, int(reset) - int(time.time()))
	return DEFAULT_RETRY_AFTER_SEC


def _error_for(response: httpx.Response) -> GithubError:
	status = response.status_code
	if status == 429 or (status == 403 and _is_rate_limited(response)):
		return GithubError("github_rate_limited", f"GitHub returned {status}", _retry_after(response))
	if status in (403, 404, 451):
		return GithubError("repo_not_found", f"GitHub returned {status}")
	if status == 409:
		return GithubError("repo_empty", "the repository has no commits")
	return GithubError("github_unavailable", f"GitHub returned {status}")
