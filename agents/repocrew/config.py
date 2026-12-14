import os
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

import certifi
from dotenv import load_dotenv

Profile = Literal["dev", "prod"]
AgentName = Literal["coordinator", "scout", "architect", "auditor"]

AGENT_NAMES: tuple[AgentName, ...] = ("coordinator", "scout", "architect", "auditor")
AGENTS_DIR = Path(__file__).resolve().parent.parent

_AGENT_BASE_PORT = {"prod": 8000, "dev": 8100}
_BRIDGE_PORT = {"prod": 8787, "dev": 8797}
_ENV_FILE = {"prod": AGENTS_DIR / ".env", "dev": AGENTS_DIR / ".env.dev"}
_CACHE_DIR = {
	"prod": Path.home() / "Library" / "Application Support" / "RepoCrew" / "cache",
	"dev": AGENTS_DIR / ".cache",
}


@dataclass(frozen=True)
class Settings:
	profile: Profile
	env_file: Path
	cache_dir: Path
	ports: dict[AgentName, int]
	bridge_port: int
	mailbox: bool

	def seed(self, agent: AgentName) -> str:
		name = f"{agent.upper()}_SEED"
		value = os.environ.get(name, "").strip()
		if not value:
			raise RuntimeError(f"{name} is missing in {self.env_file}")
		return value


def _port(name: str, default: int) -> int:
	"""An optional override from the environment or the env file, e.g. when another service already holds a port.
	Unset, the documented default applies; anything but a TCP port stops the agent at start."""
	value = os.environ.get(name, "").strip()
	if not value:
		return default
	if not value.isdigit() or not 0 < int(value) < 65536:
		raise ValueError(f"{name} must be a TCP port, got {value!r}")
	return int(value)


def load_settings(profile: str | None = None) -> Settings:
	profile = profile or os.environ.get("REPOCREW_PROFILE", "dev")
	if profile not in ("dev", "prod"):
		raise ValueError(f"REPOCREW_PROFILE must be dev or prod, got {profile!r}")

	env_file = Path(os.environ.get("REPOCREW_ENV_FILE") or _ENV_FILE[profile])
	if not env_file.is_file():
		raise FileNotFoundError(f"env file not found: {env_file}")
	load_dotenv(env_file, override=False)

	base = _AGENT_BASE_PORT[profile]
	return Settings(
		profile=profile,
		env_file=env_file,
		cache_dir=Path(os.environ.get("REPOCREW_CACHE_DIR") or _CACHE_DIR[profile]),
		ports={name: _port(f"REPOCREW_{name.upper()}_PORT", base + offset) for offset, name in enumerate(AGENT_NAMES)},
		bridge_port=_port("REPOCREW_BRIDGE_PORT", _BRIDGE_PORT[profile]),
		mailbox=profile == "prod",
	)


def use_certifi_ca_bundle() -> None:
	os.environ.setdefault("SSL_CERT_FILE", certifi.where())
