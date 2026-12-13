#!/bin/sh
# Stops only the process groups dev-up.sh recorded, then confirms every dev port is free. Never touches other processes.
set -eu
state=/tmp/repocrew-dev
ports="8799 8100 8101 8102 8103 8797 8788"
ours='fake_llm\.py|repocrew\.|wrangler|workerd'

members() {
	ps -axo pgid=,command= | awk -v group="$1" '$1 == group'
}

for signal in TERM KILL; do
	for pidfile in "$state"/*.pid; do
		[ -f "$pidfile" ] || continue
		for group in $(cat "$pidfile"); do
			# A recycled PID would belong to someone else's group: only signal groups still running our commands.
			if members "$group" | grep -Eq "$ours"; then
				kill "-$signal" -- "-$group" 2>/dev/null || true
			fi
		done
	done
	waited=0
	while [ "$waited" -lt 20 ]; do
		alive=0
		for pidfile in "$state"/*.pid; do
			[ -f "$pidfile" ] || continue
			for group in $(cat "$pidfile"); do
				if members "$group" | grep -Eq "$ours"; then alive=1; fi
			done
		done
		[ "$alive" -eq 0 ] && break
		sleep 0.5
		waited=$((waited + 1))
	done
	[ "$alive" -eq 0 ] && break
done

for pidfile in "$state"/*.pid; do
	[ -f "$pidfile" ] && rm -- "$pidfile"
done

busy=""
for port in $ports; do
	if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then busy="$busy $port"; fi
done
if [ -n "$busy" ]; then
	echo "dev-down: still listening:$busy" >&2
	exit 1
fi
echo "dev-down: stopped; ports $ports are free"
