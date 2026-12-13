#!/bin/sh
set -eu
components="$(cd "$(dirname "$0")/.." && pwd)/src/components"
[ -d "$components" ] || exit 0
if grep -rnE '#[0-9A-Fa-f]{3}([0-9A-Fa-f]{1,5})?([^0-9A-Za-z_]|$)' "$components"; then
	echo "check-hex: components must use var(--token) or Tailwind token classes, not hex colors" >&2
	exit 1
fi
