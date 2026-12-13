from pathlib import Path

import pytest

from repocrew.models import Analysis, RepoSnapshot

FIXTURES = Path(__file__).resolve().parents[2] / "shared" / "fixtures"


@pytest.fixture
def flask_snapshot() -> RepoSnapshot:
	return RepoSnapshot.parse_file(FIXTURES / "snapshot.flask.json")


@pytest.fixture
def flask_en() -> Analysis:
	return Analysis.parse_file(FIXTURES / "analysis.flask.en.json")


@pytest.fixture
def small_snapshot() -> RepoSnapshot:
	return RepoSnapshot.parse_file(FIXTURES / "snapshot.escape-string-regexp.json")


@pytest.fixture
def small_analysis() -> Analysis:
	return Analysis.parse_file(FIXTURES / "analysis.escape-string-regexp.en.json")


@pytest.fixture
def flask_analysis():
	return lambda lang: Analysis.parse_file(FIXTURES / f"analysis.flask.{lang}.json")
