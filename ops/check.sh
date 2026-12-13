#!/bin/sh
set -eu
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"

(cd agents && .venv/bin/python -m pytest -q)
pnpm -C web exec tsc --noEmit
pnpm -C web exec tsc --noEmit -p functions
# Pages Functions only forward, poll and read KV (PRD 5.1 rule 7): no LLM, no GitHub.
if grep -rEn "asi1|ASI_ONE|api.github.com|OPENAI|FALLBACK" web/functions; then
	echo "check: web/functions must not call an LLM or GitHub" >&2
	exit 1
fi
pnpm -C web exec vitest run --passWithNoTests
sh web/scripts/check-hex.sh
if [ -f ops/check-contract.sh ]; then sh ops/check-contract.sh; fi
if [ -f web/scripts/check-i18n.ts ]; then node web/scripts/check-i18n.ts; fi

echo "check: ok"
