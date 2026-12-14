import json
import logging
import time
from urllib.parse import unquote

import httpx
import pytest
import respx

from repocrew.cache import CF_API, HEAD_TTL_SEC, KV, Cache, analysis_key, kv_from_env
from repocrew.models import RepoRef

REPO = RepoRef(owner="pallets", name="flask")


async def test_keys_follow_the_prd_names_and_stay_inside_the_cache_dir(tmp_path, flask_en):
	cache = Cache(tmp_path)
	assert await cache.put_analysis(flask_en)
	sha = flask_en.repo.commitSha
	names = sorted(path.name for path in tmp_path.iterdir())
	assert names == sorted(
		[
			f"{cache.path(analysis_key(REPO, sha, 'en')).name}",
			cache.path(f"structure:pallets/flask@{sha}").name,
			cache.path("latest:pallets/flask:en").name,
		]
	)
	assert all(path.parent == tmp_path for path in tmp_path.iterdir())
	assert json.loads(cache.path("latest:pallets/flask:en").read_text()) == f"analysis:pallets/flask@{sha}:en"
	assert cache.get_structure(REPO, sha) == "en"
	assert cache.get_latest(REPO, "en") == flask_en


def test_writes_are_atomic_and_leave_no_temporary_files(tmp_path, flask_snapshot):
	cache = Cache(tmp_path)
	cache.put_snapshot(flask_snapshot)
	assert not [path for path in tmp_path.iterdir() if path.name.endswith(".tmp")]
	assert cache.get_snapshot(REPO, flask_snapshot.repo.commitSha) == flask_snapshot


def test_head_expires_after_ten_minutes(tmp_path):
	now = [10_000.0]
	cache = Cache(tmp_path, clock=lambda: now[0])
	cache.put_head(REPO, "a" * 40)
	path = cache.path("head:pallets/flask")
	stamp = path.stat().st_mtime
	now[0] = stamp + HEAD_TTL_SEC - 1
	assert cache.get_head(REPO) == "a" * 40
	now[0] = stamp + HEAD_TTL_SEC + 1
	assert cache.get_head(REPO) is None


async def test_same_sha_analysis_is_written_once(tmp_path, flask_en):
	cache = Cache(tmp_path)
	assert await cache.put_analysis(flask_en)
	path = cache.path(analysis_key(REPO, flask_en.repo.commitSha, "en"))
	before = (path.stat().st_mtime_ns, path.read_bytes())
	assert not await cache.put_analysis(flask_en.copy(update={"runId": "other"}))
	assert (path.stat().st_mtime_ns, path.read_bytes()) == before


async def test_only_a_retry_may_fill_a_missing_audit(tmp_path, flask_analysis):
	cache = Cache(tmp_path)
	partial = flask_analysis("partial.en")
	done = flask_analysis("en")
	assert await cache.put_analysis(partial)
	assert not await cache.put_analysis(done)
	assert await cache.put_analysis(done, fills_audit=True)
	assert cache.get_analysis(REPO, done.repo.commitSha, "en").status == "done"
	assert not await cache.put_analysis(partial, fills_audit=True)


def at(analysis, sha: str, lang: str | None = None):
	return analysis.copy(update={"repo": analysis.repo.copy(update={"commitSha": sha}), "lang": lang or analysis.lang})


async def test_latest_points_at_the_newest_sha(tmp_path, flask_en):
	cache = Cache(tmp_path)
	await cache.put_analysis(flask_en)
	# A run always resolves HEAD (and caches it) before it writes the analysis of a new commit.
	cache.put_head(REPO, "b" * 40)
	await cache.put_analysis(at(flask_en, "b" * 40))
	assert cache.get_latest(REPO, "en").repo.commitSha == "b" * 40
	assert cache.get_any_latest(REPO, "ko").repo.commitSha == "b" * 40


async def test_an_older_commit_never_pulls_latest_back(tmp_path, flask_en):
	now = [time.time()]
	cache = Cache(tmp_path, clock=lambda: now[0])
	old, new = "a" * 40, "b" * 40
	cache.put_head(REPO, new)
	await cache.put_analysis(at(flask_en, new))
	await cache.put_analysis(at(flask_en, new, "ja"))
	# A shared link to the old commit in a new language: stored and reachable by its sha, the pointers stay on HEAD.
	assert await cache.put_analysis(at(flask_en, old, "ja"))
	assert await cache.put_analysis(at(flask_en, old, "ko"))
	assert cache.get_analysis(REPO, old, "ja").repo.commitSha == old
	assert cache.get_latest(REPO, "ja").repo.commitSha == new
	assert cache.get_latest(REPO, "ko") is None
	# Still true once the HEAD cache is too old to skip GitHub: the last HEAD seen is what counts.
	now[0] += HEAD_TTL_SEC + 1
	assert cache.get_head(REPO) is None
	await cache.put_analysis(at(flask_en, old, "zh"))
	assert cache.get_latest(REPO, "zh") is None and cache.get_latest(REPO, "en").repo.commitSha == new
	# Without any HEAD on record, the first analysis in a language still gets a pointer, and no later one moves it.
	other = RepoRef(owner="honojs", name="hono")
	hono = flask_en.copy(update={"repo": flask_en.repo.copy(update={"owner": "honojs", "name": "hono", "fullName": "honojs/hono", "commitSha": old})})
	await cache.put_analysis(hono)
	await cache.put_analysis(hono.copy(update={"repo": hono.repo.copy(update={"commitSha": new})}))
	assert cache.get_latest(other, "en").repo.commitSha == old


def test_long_keys_get_a_hashed_file_name_that_atomic_writes_can_extend(tmp_path):
	cache = Cache(tmp_path)
	long_key = "duel:" + "o" * 39 + "/" + "r" * 100 + "@" + "a" * 40 + ":vs:" + "p" * 39 + "/" + "s" * 100 + "@" + "b" * 40 + ":en"
	path = cache.path(long_key)
	assert path.name.startswith("sha256-") and len(path.name) < 80
	assert cache.path(long_key) == path and cache.path(long_key + "x") != path
	assert cache.path("latest:pallets/flask:en").name == "latest%3Apallets%2Fflask%3Aen.json"
	cache._write(long_key, {"ok": True})
	assert cache._read(long_key) == {"ok": True}


KV_VALUES = f"{CF_API}/accounts/acct/storage/kv/namespaces/ns/values/"


def kv_key(request: httpx.Request) -> str:
	return unquote(request.url.raw_path.decode().removeprefix("/client/v4/accounts/acct/storage/kv/namespaces/ns/values/"))


@respx.mock
async def test_kv_mirror_writes_the_analysis_then_the_latest_pointer(tmp_path, flask_en):
	route = respx.put(url__startswith=KV_VALUES).mock(return_value=httpx.Response(200, json={"success": True}))
	kv = KV("acct", "ns", "kv-token")
	try:
		cache = Cache(tmp_path, kv=kv)
		assert await cache.put_analysis(flask_en)
		assert not await cache.put_analysis(flask_en)
	finally:
		await kv.aclose()
	key = analysis_key(REPO, flask_en.repo.commitSha, "en")
	assert [kv_key(call.request) for call in route.calls] == [key, "latest:pallets/flask:en"]
	first, second = (call.request for call in route.calls)
	assert "%3A" in first.url.raw_path.decode() and "%2F" in first.url.raw_path.decode()
	assert first.headers["authorization"] == "Bearer kv-token"
	assert first.headers["content-type"] == "application/octet-stream"
	assert json.loads(first.content) == json.loads(cache.path(key).read_text())
	assert second.content.decode() == key


@respx.mock
async def test_a_failed_kv_write_keeps_the_local_cache_and_never_moves_the_pointer(tmp_path, flask_en, caplog):
	route = respx.put(url__startswith=KV_VALUES).mock(return_value=httpx.Response(500))
	kv = KV("acct", "ns", "kv-token")
	try:
		cache = Cache(tmp_path, kv=kv)
		with caplog.at_level(logging.WARNING, logger="repocrew.cache"):
			assert await cache.put_analysis(flask_en)
	finally:
		await kv.aclose()
	assert route.call_count == 1
	assert cache.get_latest(REPO, "en") == flask_en
	assert "KV write" in caplog.text and "kv-token" not in caplog.text


@pytest.mark.parametrize("missing", ["CF_KV_API_TOKEN", "CF_ACCOUNT_ID", "CF_KV_NAMESPACE_ID"])
def test_prod_refuses_to_start_without_kv_settings(monkeypatch, missing):
	for name in ("CF_ACCOUNT_ID", "CF_KV_NAMESPACE_ID", "CF_KV_API_TOKEN"):
		monkeypatch.setenv(name, "set")
	monkeypatch.delenv(missing)
	with pytest.raises(RuntimeError, match=missing):
		kv_from_env("prod")


async def test_dev_without_a_kv_token_skips_kv_and_says_so(monkeypatch, caplog):
	monkeypatch.setenv("CF_ACCOUNT_ID", "acct")
	monkeypatch.setenv("CF_KV_NAMESPACE_ID", "ns")
	monkeypatch.setenv("CF_KV_API_TOKEN", "")
	with caplog.at_level(logging.WARNING, logger="repocrew.cache"):
		assert kv_from_env("dev") is None
	assert "CF_KV_API_TOKEN" in caplog.text and "skipped" in caplog.text
	monkeypatch.setenv("CF_KV_API_TOKEN", "kv-token")
	kv = kv_from_env("dev")
	assert kv.base == KV_VALUES
	await kv.aclose()
