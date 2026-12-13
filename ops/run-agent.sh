#!/bin/sh
set -eu
root="$(cd "$(dirname "$0")/.." && pwd)"
name="${1:-}"
case "$name" in
	coordinator | scout | architect | auditor) ;;
	*)
		echo "usage: ops/run-agent.sh <coordinator|scout|architect|auditor>" >&2
		exit 2
		;;
esac
python="${REPOCREW_PYTHON:-$root/agents/.venv/bin/python}"
cd "$root/agents"
exec "$python" -m "repocrew.$name"
