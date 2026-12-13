#!/bin/sh
# One command for the local stack: fake LLM (8799), 4 dev Agents (8100-8103, the Coordinator opens the bridge on 8797)
# and `wrangler pages dev` (8788). PIDs and logs live in /tmp/repocrew-dev, outside the git tree. Stop with ops/dev-down.sh.
set -eu
root="$(cd "$(dirname "$0")/.." && pwd)"
state=/tmp/repocrew-dev
ports="8799 8100 8101 8102 8103 8797 8788"

for port in $ports; do
	if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
		echo "dev-up: port $port is already in use; run ops/dev-down.sh or free it first" >&2
		exit 1
	fi
done
mkdir -p "$state" "$root/web/dist"
umask 077

# A throwaway secret per session (wrangler echoes bindings into its log), so a real BRIDGE_SECRET never reaches local logs.
secret="$(openssl rand -hex 24)"
export REPOCREW_PROFILE=dev BRIDGE_SECRET="$secret"
# Local runs never write the real Cloudflare KV and never reach a real LLM.
export CF_KV_API_TOKEN="" ASI_ONE_BASE_URL="http://127.0.0.1:8799/v1" ASI_ONE_API_KEY="fake-local" ASI_ONE_MODEL="asi1-mini"
export FALLBACK_BASE_URL="" FALLBACK_API_KEY="" FALLBACK_MODEL=""
export WRANGLER_SEND_METRICS=false WRANGLER_HIDE_BANNER=true PYTHONUNBUFFERED=1

# Each child gets its own process group, so dev-down.sh can stop pnpm, wrangler and workerd together.
set -m
start() {
	name="$1"
	shift
	nohup "$@" >"$state/$name.log" 2>&1 &
	echo "$!" >"$state/$name.pid"
}
start fake-llm "$root/agents/.venv/bin/python" "$root/agents/tests/fake_llm.py" --port 8799
for agent in scout architect auditor coordinator; do
	start "$agent" "$root/ops/run-agent.sh" "$agent"
done
start pages pnpm -C "$root/web" exec wrangler pages dev --ip 127.0.0.1 --port 8788 --binding "BRIDGE_SECRET=$secret" --show-interactive-dev-session=false

deadline=$(($(date +%s) + 90))
for port in $ports; do
	# An HTTP answer, not just an accepted TCP connection: the bridge socket is bound before its server runs.
	until curl -s -o /dev/null -m 2 "http://127.0.0.1:$port/"; do
		for pidfile in "$state"/*.pid; do
			if ! kill -0 "$(head -n 1 "$pidfile")" 2>/dev/null; then
				name="$(basename "$pidfile" .pid)"
				echo "dev-up: $name exited early; last lines of $state/$name.log:" >&2
				tail -n 15 "$state/$name.log" >&2
				sh "$root/ops/dev-down.sh" >&2
				exit 1
			fi
		done
		if [ "$(date +%s)" -ge "$deadline" ]; then
			echo "dev-up: port $port did not open within 90 s; logs in $state" >&2
			sh "$root/ops/dev-down.sh" >&2
			exit 1
		fi
		sleep 0.5
	done
done
# pnpm runs wrangler in a process group of its own: record every group under each child, not just the child's.
for pidfile in "$state"/*.pid; do
	ps -axo pid=,ppid=,pgid= | awk -v root="$(head -n 1 "$pidfile")" '
		{ parent[$1] = $2; group[$1] = $3 }
		END { for (p in parent) { q = p; while (q > 1 && q != root) q = parent[q]; if (q == root) print group[p] } }' | sort -u >"$pidfile.groups"
	mv -- "$pidfile.groups" "$pidfile"
done
echo "dev-up: fake LLM :8799, agents :8100-8103, bridge :8797, pages dev http://127.0.0.1:8788 (logs in $state)"
