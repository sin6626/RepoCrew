import time

import httpx
import pytest
import respx

from repocrew.github import (
	MAX_FILE_BYTES,
	GitHub,
	GithubError,
	Usage,
	check_repo,
	quote_path,
	require_safe_url,
)
from repocrew.models import RepoRef

REPO = RepoRef(owner="pallets", name="flask")
SHA = "a" * 40
HEAD_URL = "https://api.github.com/repos/pallets/flask/commits/HEAD"
RAW_URL = f"https://raw.githubusercontent.com/pallets/flask/{SHA}/src/app.py"


@pytest.fixture
async def github():
	client = GitHub(token="ghp_test")
	yield client
	await client.aclose()


@pytest.fixture
async def anonymous():
	client = GitHub(token=None)
	yield client
	await client.aclose()


def head_ok(remaining: int = 4999) -> httpx.Response:
	return httpx.Response(200, json={"sha": SHA}, headers={"x-ratelimit-remaining": str(remaining)})


async def resolve_error(github: GitHub) -> GithubError:
	with pytest.raises(GithubError) as raised:
		await github.resolve_head(REPO, Usage())
	return raised.value


@respx.mock
async def test_resolve_head_returns_the_commit_sha_and_counts_one_call(github):
	respx.get(HEAD_URL).mock(return_value=head_ok())
	usage = Usage()
	assert await github.resolve_head(REPO, usage) == SHA
	assert (usage.rest_calls, usage.rate_limit_remaining) == (1, 4999)
	assert respx.calls.last.request.headers["authorization"] == "Bearer ghp_test"


@respx.mock
async def test_404_and_451_map_to_repo_not_found(github):
	for status in (404, 451):
		respx.get(HEAD_URL).mock(return_value=httpx.Response(status))
		assert (await resolve_error(github)).code == "repo_not_found"


@respx.mock
async def test_409_maps_to_repo_empty(github):
	respx.get(HEAD_URL).mock(return_value=httpx.Response(409, json={"message": "Git Repository is empty."}))
	assert (await resolve_error(github)).code == "repo_empty"


@respx.mock
async def test_403_with_exhausted_quota_is_rate_limited_until_reset(github):
	reset = int(time.time()) + 1800
	respx.get(HEAD_URL).mock(return_value=httpx.Response(403, headers={"x-ratelimit-remaining": "0", "x-ratelimit-reset": str(reset)}))
	error = await resolve_error(github)
	assert error.code == "github_rate_limited"
	assert 1795 <= error.retry_after_sec <= 1800


@respx.mock
async def test_429_and_secondary_limit_use_retry_after(github):
	for status in (429, 403):
		respx.get(HEAD_URL).mock(return_value=httpx.Response(status, headers={"retry-after": "42"}))
		error = await resolve_error(github)
		assert (error.code, error.retry_after_sec) == ("github_rate_limited", 42)


@respx.mock
async def test_403_without_rate_limit_headers_means_the_repo_is_not_accessible(github):
	respx.get(HEAD_URL).mock(return_value=httpx.Response(403))
	assert (await resolve_error(github)).code == "repo_not_found"


@respx.mock
async def test_quota_below_50_stops_a_cold_start_with_retry_after(github):
	reset = int(time.time()) + 600
	respx.get(HEAD_URL).mock(return_value=httpx.Response(200, json={"sha": SHA}, headers={"x-ratelimit-remaining": "49", "x-ratelimit-reset": str(reset)}))
	error = await resolve_error(github)
	assert error.code == "github_rate_limited"
	assert 595 <= error.retry_after_sec <= 600
	respx.get(HEAD_URL).mock(return_value=head_ok(50))
	assert await github.resolve_head(REPO, Usage()) == SHA


@respx.mock
async def test_anonymous_dev_quota_uses_a_lower_floor(anonymous):
	respx.get(HEAD_URL).mock(return_value=head_ok(10))
	assert await anonymous.resolve_head(REPO, Usage()) == SHA
	assert "authorization" not in respx.calls.last.request.headers
	respx.get(HEAD_URL).mock(return_value=head_ok(4))
	assert (await resolve_error(anonymous)).code == "github_rate_limited"


@respx.mock
async def test_5xx_maps_to_github_unavailable(github):
	respx.get(HEAD_URL).mock(return_value=httpx.Response(502))
	assert (await resolve_error(github)).code == "github_unavailable"


@respx.mock
async def test_timeout_maps_to_github_unavailable(github):
	respx.get(HEAD_URL).mock(side_effect=httpx.ConnectTimeout("slow"))
	assert (await resolve_error(github)).code == "github_unavailable"


@respx.mock
async def test_follows_two_same_host_redirects(github):
	hop1 = "https://api.github.com/repositories/1/commits/HEAD"
	hop2 = "https://api.github.com/repositories/2/commits/HEAD"
	respx.get(HEAD_URL).mock(return_value=httpx.Response(301, headers={"location": hop1}))
	respx.get(hop1).mock(return_value=httpx.Response(301, headers={"location": hop2}))
	respx.get(hop2).mock(return_value=head_ok())
	assert await github.resolve_head(REPO, Usage()) == SHA


@respx.mock
async def test_rejects_a_third_redirect(github):
	hops = [f"https://api.github.com/repositories/{i}/commits/HEAD" for i in range(3)]
	respx.get(HEAD_URL).mock(return_value=httpx.Response(301, headers={"location": hops[0]}))
	for current, following in zip(hops, hops[1:]):
		respx.get(current).mock(return_value=httpx.Response(301, headers={"location": following}))
	respx.get(hops[2]).mock(return_value=head_ok())
	error = await resolve_error(github)
	assert error.code == "github_unavailable"
	assert "more than 2 redirects" in str(error)


@respx.mock
async def test_rejects_a_redirect_to_another_host(github):
	respx.get(HEAD_URL).mock(return_value=httpx.Response(302, headers={"location": "https://evil.example/steal"}))
	error = await resolve_error(github)
	assert error.code == "github_unavailable"
	assert "evil.example" in str(error)
	assert not any(call.request.url.host == "evil.example" for call in respx.calls)


def test_only_https_github_hosts_are_allowed():
	require_safe_url(httpx.URL("https://api.github.com/repos/a/b"))
	require_safe_url(httpx.URL("https://raw.githubusercontent.com/a/b/c/d"))
	for url in ("http://api.github.com/x", "https://evil.example/x", "https://169.254.169.254/latest", "https://api.github.com.evil.example/x"):
		with pytest.raises(ValueError):
			require_safe_url(httpx.URL(url))


def test_repo_names_are_validated_and_paths_are_encoded():
	for owner, name in (("pallets", "../etc"), ("-bad", "x"), ("a" * 40, "x"), ("ok", "a/b"), ("ok", "..")):
		with pytest.raises(GithubError) as raised:
			check_repo(RepoRef(owner=owner, name=name))
		assert raised.value.code == "invalid_input"
	assert quote_path("docs/my file#1?.md") == "docs/my%20file%231%3F.md"


@respx.mock
async def test_raw_sends_the_token_and_reads_the_whole_small_file(github):
	respx.get(RAW_URL).mock(return_value=httpx.Response(200, content=b"print('hi')\n"))
	assert await github.raw(REPO, SHA, "src/app.py") == b"print('hi')\n"
	assert respx.calls.last.request.headers["authorization"] == "Bearer ghp_test"


@respx.mock
async def test_raw_stops_reading_past_512_kb(github):
	respx.get(RAW_URL).mock(return_value=httpx.Response(200, content=b"x" * (MAX_FILE_BYTES + 1)))
	assert await github.raw(REPO, SHA, "src/app.py") is None


@respx.mock
async def test_raw_prefix_asks_for_a_byte_range(github):
	respx.get(RAW_URL).mock(return_value=httpx.Response(206, content=b"y" * 100))
	assert await github.raw(REPO, SHA, "src/app.py", prefix_bytes=100) == b"y" * 100
	assert respx.calls.last.request.headers["range"] == "bytes=0-99"


@respx.mock
async def test_raw_missing_file_is_skipped_but_rate_limit_is_raised(github):
	respx.get(RAW_URL).mock(return_value=httpx.Response(404))
	assert await github.raw(REPO, SHA, "src/app.py") is None
	respx.get(RAW_URL).mock(return_value=httpx.Response(429, headers={"retry-after": "7"}))
	with pytest.raises(GithubError) as raised:
		await github.raw(REPO, SHA, "src/app.py")
	assert (raised.value.code, raised.value.retry_after_sec) == ("github_rate_limited", 7)


@respx.mock
async def test_raw_path_segments_are_url_encoded(github):
	route = respx.get(f"https://raw.githubusercontent.com/pallets/flask/{SHA}/docs/my%20file%231.md").mock(return_value=httpx.Response(200, content=b"ok"))
	assert await github.raw(REPO, SHA, "docs/my file#1.md") == b"ok"
	assert route.called
