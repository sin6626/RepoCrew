import re
import sys
from pathlib import Path

import httpx
import pytest
import respx

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import warm_presets  # noqa: E402
from repocrew.cache import analysis_key  # noqa: E402
from repocrew.models import RepoRef, StageRecord  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]


def test_duel_presets_match_the_web_app():
	source = (ROOT / "web" / "src" / "lib" / "duel.ts").read_text()
	block = source[source.index("export const DUEL_PRESETS") : source.index("];", source.index("export const DUEL_PRESETS"))]
	pairs = re.findall(r'a: \{ owner: "([^"]+)", repo: "([^"]+)" \}, b: \{ owner: "([^"]+)", repo: "([^"]+)" \}', block)
	web = [(f"{a}/{b}".lower(), f"{c}/{d}".lower()) for a, b, c, d in pairs]
	assert web == [(first.lower(), second.lower()) for first, second in warm_presets.DUEL_PRESETS]
	assert {name.lower() for pair in warm_presets.DUEL_PRESETS for name in pair} <= {name.lower() for name in warm_presets.PRESETS}


async def test_replace_forgets_exactly_this_commit(tmp_path, flask_analysis, flask_en):
	cache = warm_presets.Cache(tmp_path)
	repo = RepoRef(owner="pallets", name="flask")
	sha = flask_en.repo.commitSha
	cache.put_head(repo, sha)
	for lang in ("en", "zh"):
		await cache.put_analysis(flask_analysis(lang))
	other = flask_en.copy(update={"repo": flask_en.repo.copy(update={"commitSha": "c" * 40})})
	cache._write(analysis_key(repo, other.repo.commitSha, "en"), {"kept": True})
	removed = warm_presets.forget(cache, repo, sha)
	assert set(removed) == {analysis_key(repo, sha, "en"), analysis_key(repo, sha, "zh"), f"structure:pallets/flask@{sha}", "latest:pallets/flask:en", "latest:pallets/flask:zh"}
	assert cache.get_analysis(repo, sha, "en") is None and cache.path(analysis_key(repo, "c" * 40, "en")).is_file()
	assert cache.get_head(repo) == sha


def test_only_asi_one_results_count_as_warm(flask_en, flask_analysis):
	assert warm_presets.problems(flask_en) is None
	fallback = flask_en.copy(update={"stages": [stage.copy(update={"provider": "fallback"}) if stage.stage == "architect" else stage for stage in flask_en.stages]})
	assert "providers" in warm_presets.problems(fallback)
	assert warm_presets.problems(flask_analysis("en").copy(update={"status": "partial", "audit": None})) == "status partial"
	assert warm_presets.problems(None) == "no analysis"


@respx.mock
async def test_warm_generates_english_first_then_localizes_then_duels(world):
	service, specialists = world
	for owner, name, sha in (("pallets", "flask", "49943b5a94413a530761350f04e896f76e8d620e"), ("honojs", "hono", "1" * 40)):
		respx.get(f"https://api.github.com/repos/{owner}/{name}/commits/HEAD").mock(return_value=httpx.Response(200, json={"sha": sha}, headers={"x-ratelimit-remaining": "50"}))
	rows = await warm_presets.warm(service, ["pallets/flask", "honojs/hono"], ["zh", "en"], duels=True, replace=True)
	assert [(row.target.split("@")[0], row.lang) for row in rows] == [("pallets/flask", "en"), ("pallets/flask", "zh"), ("honojs/hono", "en"), ("honojs/hono", "zh"), ("pallets/flask vs honojs/hono", "zh"), ("pallets/flask vs honojs/hono", "en")]
	assert all(row.ok for row in rows), rows
	assert specialists.calls == {"scout": 2, "architect": 4, "auditor": 6}


def test_arguments_reject_anything_but_repositories(tmp_path):
	with pytest.raises(SystemExit):
		warm_presets.parse_args(["--cache-dir", str(tmp_path), "--repos", "not a repo"])
	args = warm_presets.parse_args(["--cache-dir", str(tmp_path)])
	assert args.repos == list(warm_presets.PRESETS) and args.langs == ["en", "zh", "ja", "ko"] and not args.duels and not args.replace
