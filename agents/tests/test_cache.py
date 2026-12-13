import json

from repocrew.cache import HEAD_TTL_SEC, Cache, analysis_key
from repocrew.models import RepoRef

REPO = RepoRef(owner="pallets", name="flask")


def test_keys_follow_the_prd_names_and_stay_inside_the_cache_dir(tmp_path, flask_en):
	cache = Cache(tmp_path)
	assert cache.put_analysis(flask_en)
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


def test_same_sha_analysis_is_written_once(tmp_path, flask_en):
	cache = Cache(tmp_path)
	assert cache.put_analysis(flask_en)
	path = cache.path(analysis_key(REPO, flask_en.repo.commitSha, "en"))
	before = (path.stat().st_mtime_ns, path.read_bytes())
	assert not cache.put_analysis(flask_en.copy(update={"runId": "other"}))
	assert (path.stat().st_mtime_ns, path.read_bytes()) == before


def test_only_a_retry_may_fill_a_missing_audit(tmp_path, flask_analysis):
	cache = Cache(tmp_path)
	partial = flask_analysis("partial.en")
	done = flask_analysis("en")
	assert cache.put_analysis(partial)
	assert not cache.put_analysis(done)
	assert cache.put_analysis(done, fills_audit=True)
	assert cache.get_analysis(REPO, done.repo.commitSha, "en").status == "done"
	assert not cache.put_analysis(partial, fills_audit=True)


def test_latest_points_at_the_newest_sha(tmp_path, flask_en):
	cache = Cache(tmp_path)
	cache.put_analysis(flask_en)
	newer = flask_en.copy(update={"repo": flask_en.repo.copy(update={"commitSha": "b" * 40})})
	cache.put_analysis(newer)
	assert cache.get_latest(REPO, "en").repo.commitSha == "b" * 40
	assert cache.get_any_latest(REPO, "ko").repo.commitSha == "b" * 40
