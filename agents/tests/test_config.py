import os
from pathlib import Path

import pytest

from repocrew.config import load_settings


@pytest.fixture
def env_file(tmp_path, monkeypatch):
	path = tmp_path / "test.env"
	path.write_text("COORDINATOR_SEED=test-seed\n")
	monkeypatch.setattr(os, "environ", {"REPOCREW_ENV_FILE": str(path), "HOME": os.environ["HOME"]})
	return path


def test_dev_profile_uses_its_own_ports_and_no_mailbox(env_file):
	settings = load_settings("dev")

	assert settings.ports == {"coordinator": 8100, "scout": 8101, "architect": 8102, "auditor": 8103}
	assert settings.bridge_port == 8797
	assert settings.mailbox is False
	assert settings.cache_dir.name == ".cache"


def test_prod_profile_keeps_cache_outside_the_worktree(env_file):
	settings = load_settings("prod")

	assert settings.ports["coordinator"] == 8000
	assert settings.bridge_port == 8787
	assert settings.mailbox is True
	assert settings.cache_dir == Path.home() / "Library" / "Application Support" / "RepoCrew" / "cache"


def test_cache_dir_override(env_file, monkeypatch, tmp_path):
	monkeypatch.setenv("REPOCREW_CACHE_DIR", str(tmp_path / "cache"))

	assert load_settings("prod").cache_dir == tmp_path / "cache"


def test_seed_is_read_from_env_file_and_missing_seed_fails(env_file):
	settings = load_settings("dev")

	assert settings.seed("coordinator") == "test-seed"
	with pytest.raises(RuntimeError, match="SCOUT_SEED"):
		settings.seed("scout")


def test_unknown_profile_is_rejected(env_file):
	with pytest.raises(ValueError):
		load_settings("staging")
