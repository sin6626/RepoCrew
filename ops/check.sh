#!/bin/sh
set -eu
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"

(cd agents && .venv/bin/python -m pytest -q)
pnpm -C web exec tsc --noEmit
pnpm -C web exec vitest run --passWithNoTests
sh web/scripts/check-hex.sh
if [ -f ops/check-contract.sh ]; then sh ops/check-contract.sh; fi
if [ -f web/scripts/check-i18n.ts ]; then node web/scripts/check-i18n.ts; fi

echo "check: ok"
