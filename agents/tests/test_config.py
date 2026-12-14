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


PORT_VARIABLES = ("REPOCREW_COORDINATOR_PORT", "REPOCREW_SCOUT_PORT", "REPOCREW_ARCHITECT_PORT", "REPOCREW_AUDITOR_PORT", "REPOCREW_BRIDGE_PORT")


def test_without_overrides_every_profile_keeps_its_documented_ports(env_file):
	assert not any(name in os.environ for name in PORT_VARIABLES)
	assert load_settings("prod").ports == {"coordinator": 8000, "scout": 8001, "architect": 8002, "auditor": 8003}
	assert load_settings("prod").bridge_port == 8787
	assert load_settings("dev").ports == {"coordinator": 8100, "scout": 8101, "architect": 8102, "auditor": 8103}


def test_a_port_another_service_holds_can_be_moved_without_code(env_file, monkeypatch):
	monkeypatch.setenv("REPOCREW_SCOUT_PORT", "8011")
	monkeypatch.setenv("REPOCREW_BRIDGE_PORT", " 8788 ")
	settings = load_settings("prod")
	assert settings.ports == {"coordinator": 8000, "scout": 8011, "architect": 8002, "auditor": 8003}
	assert settings.bridge_port == 8788


def test_overrides_in_the_env_file_reach_every_agent(env_file):
	env_file.write_text("COORDINATOR_SEED=test-seed\nREPOCREW_ARCHITECT_PORT=8012\n")
	assert load_settings("prod").ports["architect"] == 8012


@pytest.mark.parametrize("value", ["0", "65536", "80a", "-1", "8001.5"])
def test_a_port_override_that_is_not_a_port_stops_the_agent(env_file, monkeypatch, value):
	monkeypatch.setenv("REPOCREW_AUDITOR_PORT", value)
	with pytest.raises(ValueError, match="REPOCREW_AUDITOR_PORT"):
		load_settings("prod")
