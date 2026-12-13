#!/bin/sh
set -eu
root="$(cd "$(dirname "$0")/.." && pwd)"
out="$root/.workflow/gates/g0-egress.md"
samples="${SAMPLES:-5}"
tmp="$(mktemp -d)"
trap 'rmdir "$tmp" 2>/dev/null || true' EXIT

fmt='%{http_code} %{time_connect} %{time_appconnect} %{time_starttransfer} %{time_total} %{num_connects}\n'

median() { sort -n | awk '{ v[NR] = $1 } END { if (NR == 0) { print "n/a"; exit } m = (NR % 2) ? v[(NR + 1) / 2] : (v[NR / 2] + v[NR / 2 + 1]) / 2; printf "%.3f", m }'; }
maximum() { sort -n | tail -1 | awk '{ printf "%.3f", $1 }'; }

probe() {
	label="$1"
	url="$2"
	i=0
	while [ "$i" -lt "$samples" ]; do
		curl -sS -o /dev/null -w "$fmt" --max-time 20 "$url" >>"$tmp/$label.new" || echo "000 0 0 0 0 0" >>"$tmp/$label.new"
		curl -sS -o /dev/null -o /dev/null -w "$fmt" --max-time 20 "$url" "$url" | tail -1 >>"$tmp/$label.reuse" || echo "000 0 0 0 0 0" >>"$tmp/$label.reuse"
		i=$((i + 1))
	done
	status="$(awk '{ print $1 }' "$tmp/$label.new" | sort | uniq -c | awk '{ printf "%s%s×%s", (NR > 1 ? ", " : ""), $2, $1 }')"
	connect="$(awk '{ print $2 }' "$tmp/$label.new" | median)"
	tls="$(awk '{ print $3 }' "$tmp/$label.new" | median)"
	ttfb="$(awk '{ print $4 }' "$tmp/$label.new" | median)"
	ttfb_max="$(awk '{ print $4 }' "$tmp/$label.new" | maximum)"
	reuse="$(awk '{ print $4 }' "$tmp/$label.reuse" | median)"
	reused="$(awk '$6 == 0' "$tmp/$label.reuse" | wc -l | tr -d ' ')"
	rm -f -- "$tmp/$label.new"
	rm -f -- "$tmp/$label.reuse"
	echo "| \`$label\` | $status | $connect | $tls | $ttfb | $ttfb_max | $reuse | $reused/$samples |"
}

trace="$(curl -sS --max-time 10 https://www.cloudflare.com/cdn-cgi/trace || true)"
loc="$(echo "$trace" | awk -F= '$1 == "loc" { print $2 }')"
colo="$(echo "$trace" | awk -F= '$1 == "colo" { print $2 }')"
env_proxy="no"
if [ -n "${HTTPS_PROXY:-}${https_proxy:-}${ALL_PROXY:-}${all_proxy:-}" ]; then env_proxy="yes"; fi
system_proxy="$(scutil --proxy 2>/dev/null | awk '$1 == "HTTPSEnable" { e = $3 } $1 == "HTTPSProxy" { h = $3 } $1 == "HTTPSPort" { p = $3 } END { print (e == 1 ? "on " h ":" p : "off") }')"

rows="$(
	probe github-api https://api.github.com/rate_limit
	probe raw-githubusercontent https://raw.githubusercontent.com/pallets/flask/main/README.md
	probe asi1-api https://api.asi1.ai/v1/models
)"

cat >"$out" <<EOF
# G0 出网探针

| 项 | 值 |
| --- | --- |
| 时间 | $(date '+%Y-%m-%d %H:%M:%S %Z') |
| 执行上下文 | 交互 shell（launchd 上下文在 S1 和 G-B 复测） |
| 每个目标的样本数 | $samples |
| Cloudflare 看到的出口 | loc=${loc:-unknown} colo=${colo:-unknown} |
| 环境变量代理 | $env_proxy |
| macOS 系统 HTTPS 代理 | $system_proxy |

时间单位为秒。新建连接每次都是新的 curl 进程；复用连接是同一个 curl 进程里对同一 URL 的第二次请求。\`api.asi1.ai\` 不带 Key，返回 401 属正常，只测时延。

| 目标 | HTTP 状态 | TCP 建连 p50 | TLS 完成 p50 | 首字节 p50 | 首字节最大 | 复用连接首字节 p50 | 确认复用 |
| --- | --- | --- | --- | --- | --- | --- | --- |
$rows
EOF

cat "$out"
