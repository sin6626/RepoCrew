import json
import os
import re
from pathlib import Path

import httpx
import pytest
import respx

from repocrew.config import load_settings
from repocrew.github import GitHub, GithubError
from repocrew.models import (
	MAX_CITABLE_PATHS,
	MAX_CITABLE_PATHS_JSON_BYTES,
	MAX_EXCERPT_FILES,
	MAX_EXCERPT_JSON_BYTES,
	MAX_EXCERPT_LINES,
	MAX_EXCERPTS_TOTAL_JSON_BYTES,
	MAX_TREE_SUMMARY_JSON_BYTES,
	RepoRef,
	RepoSnapshot,
	json_bytes,
)
from conftest import AGENT_README, AGENT_SOURCE
from repocrew.scout import github_token, scout
from repocrew.validate import is_tiny

REPO = RepoRef(owner="Acme", name="Widget")
SHA = "b" * 40
API = "https://api.github.com/repos/acme/widget"
RAW = re.compile(rf"https://raw\.githubusercontent\.com/Acme/Widget/{SHA}/(?P<path>.+)")


def mock_repo(files: dict[str, str | int], languages: dict[str, int] | None = None, truncated: bool = False):
	respx.get(API).mock(return_value=httpx.Response(200, json={"full_name": "Acme/Widget", "default_branch": "main", "description": "A widget", "stargazers_count": 7}, headers={"x-ratelimit-remaining": "4000"}))
	respx.get(f"{API}/languages").mock(return_value=httpx.Response(200, json={"Python": 1000} if languages is None else languages))
	tree = [{"path": p, "type": "blob", "size": c if isinstance(c, int) else len(c.encode())} for p, c in files.items()]
	respx.get(f"{API}/git/trees/{SHA}").mock(return_value=httpx.Response(200, json={"tree": tree, "truncated": truncated}))

	def serve(request: httpx.Request, path: str) -> httpx.Response:
		content = files.get(httpx.URL(f"/{path}").path.lstrip("/"))
		if not isinstance(content, str):
			return httpx.Response(404)
		data = content.encode()
		if byte_range := request.headers.get("range"):
			end = int(byte_range.split("-")[1])
			return httpx.Response(206, content=data[: end + 1])
		return httpx.Response(200, content=data)

	return respx.get(url__regex=RAW).mock(side_effect=serve)


@pytest.fixture
async def github():
	client = GitHub(token="ghp_test")
	yield client
	await client.aclose()


SMALL_REPO = {
	"README.md": "# Widget\nMakes widgets.\n",
	"pyproject.toml": '[project]\nname = "widget"\n[project.scripts]\nwidget = "widget.cli:main"\n',
	"widget/cli.py": "def main():\n\treturn 0\n",
	"widget/app.py": "from widget.core import run\n",
	"widget/core.py": "def run():\n\treturn 'ok'\n" * 3,
	"widget/routes.py": "ROUTES = []\n",
	"tests/test_core.py": "def test_run():\n\tassert True\n",
	"examples/app.py": "print('example')\n",
	"node_modules/lib/index.js": "module.exports = 1\n",
	"dist/bundle.js": "x\n",
	"web/vendor.min.js": "x\n",
	"assets/logo.png": 2048,
	"poetry.lock": "lock\n",
	"data/huge.py": 600 * 1024,
}


@respx.mock
async def test_snapshot_keeps_real_paths_and_orders_excerpts_by_priority(github):
	raw = mock_repo(SMALL_REPO)
	snapshot = await scout(github, REPO, SHA)

	assert RepoSnapshot.parse_raw(snapshot.json()) == snapshot
	assert (snapshot.repo.owner, snapshot.repo.name, snapshot.repo.fullName) == ("acme", "widget", "Acme/Widget")
	assert snapshot.github.restCalls == 3
	assert snapshot.coverage.totalFiles == len(SMALL_REPO)
	assert snapshot.coverage.keptFiles == 8
	ignored = {"node_modules/lib/index.js", "dist/bundle.js", "web/vendor.min.js", "assets/logo.png", "poetry.lock", "data/huge.py"}
	assert not ignored & set(snapshot.citablePaths)
	assert [(e.path, e.reason) for e in snapshot.excerpts] == [
		("pyproject.toml", "manifest"),
		("README.md", "readme"),
		("widget/cli.py", "entry"),
		("widget/app.py", "entry"),
		("widget/routes.py", "config"),
		("widget/core.py", "core"),
	]
	assert snapshot.citablePaths[: len(snapshot.excerpts)] == [e.path for e in snapshot.excerpts]
	fetched = {call.request.url.path.split(f"{SHA}/")[1] for call in raw.calls}
	assert not ignored & fetched
	assert all(call.request.headers["authorization"] == "Bearer ghp_test" for call in raw.calls)


@respx.mock
async def test_empty_languages_short_circuit_to_repo_no_code(github):
	raw = mock_repo(SMALL_REPO, languages={})
	with pytest.raises(GithubError) as raised:
		await scout(github, REPO, SHA)
	assert raised.value.code == "repo_no_code"
	assert not raw.called


@respx.mock
async def test_a_repository_without_a_single_source_file_is_repo_no_code(github):
	mock_repo({"README.md": "# list\n", "docs/guide.md": "x\n", "docs/faq.md": "y\n", "contributing.md": "x\n", ".github/workflows/ci.yml": "on: push\n", "media/logo.svg": "<svg/>", "LICENSE": "MIT\n"})
	with pytest.raises(GithubError) as raised:
		await scout(github, REPO, SHA)
	assert raised.value.code == "repo_no_code"


@respx.mock
async def test_a_single_file_agent_repository_is_scouted(github, tiny_snapshot):
	"""A README and one agent.py (tiamojito/pride-prejudice-agent): one real source file is enough."""
	mock_repo({"README.md": AGENT_README, "agent.py": AGENT_SOURCE})
	snapshot = await scout(github, REPO, SHA)
	assert sorted(snapshot.citablePaths) == ["README.md", "agent.py"]
	agent = next(excerpt for excerpt in snapshot.excerpts if excerpt.path == "agent.py")
	assert (agent.startLine, agent.endLine, agent.content) == (1, AGENT_SOURCE.count("\n"), AGENT_SOURCE.rstrip("\n"))
	assert snapshot.coverage.keptFiles == 2 and is_tiny(snapshot)


@respx.mock
async def test_all_source_reads_failing_is_github_unavailable(github):
	mock_repo(SMALL_REPO)
	respx.get(url__regex=RAW).mock(return_value=httpx.Response(503))
	with pytest.raises(GithubError) as raised:
		await scout(github, REPO, SHA)
	assert raised.value.code == "github_unavailable"


@respx.mock
async def test_one_unreachable_source_file_is_skipped_not_fatal(github):
	respx.get(f"https://raw.githubusercontent.com/Acme/Widget/{SHA}/widget/core.py").mock(side_effect=httpx.ConnectTimeout("slow"))
	mock_repo(SMALL_REPO)
	snapshot = await scout(github, REPO, SHA)
	assert "widget/core.py" not in {e.path for e in snapshot.excerpts}
	assert "widget/cli.py" in {e.path for e in snapshot.excerpts}


@respx.mock
async def test_excerpt_budgets_hold_with_tab_and_quote_dense_sources(github):
	line = '\t"key": "value",\t\'x\'\t"y"' * 3
	files = {f"pkg/mod{i:02}.py": "\n".join([line] * 400) for i in range(40)}
	files |= {"package.json": json.dumps({"name": "w", "main": "pkg/mod00.py"}), "README.md": "\n".join(["# Widget"] * 500)}
	mock_repo(files)
	snapshot = await scout(github, REPO, SHA)

	sizes = [json_bytes(e.content) for e in snapshot.excerpts]
	assert len(snapshot.excerpts) <= MAX_EXCERPT_FILES
	assert max(sizes) <= MAX_EXCERPT_JSON_BYTES
	assert sum(sizes) <= MAX_EXCERPTS_TOTAL_JSON_BYTES
	assert sum(sizes) > MAX_EXCERPTS_TOTAL_JSON_BYTES * 0.9
	assert all(e.endLine - e.startLine + 1 <= MAX_EXCERPT_LINES for e in snapshot.excerpts)
	assert all(e.content.count("\n") + 1 == e.endLine for e in snapshot.excerpts)
	assert sum(len(e.content.encode()) for e in snapshot.excerpts) < sum(sizes)


@respx.mock
async def test_citable_paths_stop_at_600_entries_and_32_kb(github):
	files = {f"src/{'deep/' * 3}{'q' * 40}_{i:04}.py": "x = 1\n" for i in range(900)}
	mock_repo(files)
	snapshot = await scout(github, REPO, SHA)
	assert len(snapshot.citablePaths) <= MAX_CITABLE_PATHS
	assert json_bytes(snapshot.citablePaths) <= MAX_CITABLE_PATHS_JSON_BYTES
	assert json_bytes(snapshot.citablePaths) > MAX_CITABLE_PATHS_JSON_BYTES * 0.9
	assert set(snapshot.citablePaths) <= set(files)


@respx.mock
async def test_citable_paths_share_slots_across_top_level_directories(github):
	files = {f"{top}/{i:03}/x.py": "x = 1\n" for top in ("alpha", "beta") for i in range(400)}
	files["README.md"] = "# w\n"
	mock_repo(files)
	snapshot = await scout(github, REPO, SHA)
	tops = [path.split("/")[0] for path in snapshot.citablePaths]
	assert abs(tops.count("alpha") - tops.count("beta")) <= len(snapshot.excerpts)


@respx.mock
async def test_tree_summary_folds_deep_directories_to_fit_16_kb(github):
	files = {f'a{i % 50}/"b"\t{i % 7}/c/d/{i:05}.py': "x = 1\n" for i in range(4000)}
	mock_repo(files, truncated=True)
	snapshot = await scout(github, REPO, SHA)
	assert json_bytes(snapshot.treeSummary) <= MAX_TREE_SUMMARY_JSON_BYTES
	assert "files)" in snapshot.treeSummary
	assert snapshot.coverage.treeTruncated is True


def test_prod_profile_refuses_to_start_without_a_token(monkeypatch, tmp_path):
	env = tmp_path / "prod.env"
	env.write_text("GITHUB_TOKEN=\n")
	monkeypatch.setattr(os, "environ", {"REPOCREW_ENV_FILE": str(env), "HOME": str(Path.home())})
	with pytest.raises(RuntimeError, match="GITHUB_TOKEN is required"):
		github_token(load_settings("prod"))
	assert github_token(load_settings("dev")) is None
	monkeypatch.setitem(os.environ, "GITHUB_TOKEN", "ghp_x")
	assert github_token(load_settings("prod")) == "ghp_x"
