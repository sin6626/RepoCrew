#!/bin/sh
# Loads shared/fixtures into the KV that `wrangler pages dev` simulates, so GET /api/analysis answers without any Agent.
# Keys and values come from repocrew.cache, the same code the Coordinator uses to write the real KV.
set -eu
root="$(cd "$(dirname "$0")/.." && pwd)"
bulk="$(mktemp /tmp/repocrew-kv-bulk.XXXXXX)"
trap 'rm -f -- "$bulk"' EXIT

cd "$root/agents"
.venv/bin/python - "$root/shared/fixtures" "$bulk" <<'PY'
import json
import sys
from pathlib import Path

from repocrew.cache import analysis_key, encode, repo_key
from repocrew.models import Analysis

fixtures, out = Path(sys.argv[1]), Path(sys.argv[2])
pairs = []
for path in sorted(fixtures.glob("analysis.*.json")):
	if ".partial." in path.name:
		continue  # same sha and lang as the done fixture; the edge copy holds one analysis per key
	analysis = Analysis.parse_file(path)
	key = analysis_key(analysis.repo, analysis.repo.commitSha, analysis.lang)
	pairs += [{"key": key, "value": encode(json.loads(analysis.json()))}, {"key": f"latest:{repo_key(analysis.repo)}:{analysis.lang}", "value": key}]
	print(f"seed {key}")
out.write_text(json.dumps(pairs, ensure_ascii=False))
PY
WRANGLER_SEND_METRICS=false WRANGLER_HIDE_BANNER=true pnpm -C "$root/web" exec wrangler kv bulk put "$bulk" --binding REPOCREW_KV --local
