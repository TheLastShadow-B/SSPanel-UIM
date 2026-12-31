#!/usr/bin/env bash
# Is the reference panel exact and repeatable? One line per item, then the RESULT line.
# Run it from the root of the worktree: v2/bin/panel host v2/tools/reference/check-reference.sh
#
# The panel is built from nothing twice, one after the other. The old suite runs
# twice at the same time next to it, each run with its own database, Redis and clock.
set -uo pipefail

here=$(cd "$(dirname "$0")" && pwd)
ref() { bash "$here/reference.sh" "$@"; }
url=http://127.0.0.1:$((PANEL_PORT_BASE + 10))
host=panel.example.com
key=reference-node-key
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

ok=0 all=0
item() { # item <what> <got> <expected>
  all=$((all + 1))
  if [ "$2" = "$3" ]; then ok=$((ok + 1)); echo "ok    $1"; else echo "FAIL  $1"; echo "      got      ${2:-nothing}"; echo "      expected $3"; fi
}

get() { # get <host> <key>: status and body of the node ping
  curl -s -m 10 -w ' %{http_code}' -H "Host: $1" "$url/mod_mu/func/ping?key=$2" 2>/dev/null
}

# a page put together from several templates: PHP waits for the clock to move while it compiles them
page() { curl -s -m 10 -o /dev/null -w '%{http_code}' -H "Host: $host" "$url/auth/login" 2>/dev/null; }

date_header() { curl -s -m 10 -o /dev/null -D - -H "Host: $host" "$url/" | tr -d '\r' | sed -n 's/^Date: //p'; }

# the three clocks: PHP behind the web server, PHP on the command line, the database
clocks() { ref now 2>/dev/null | tr '\n' ' ' | sed 's/ $//'; }
all_three() { echo "web $1 cli $1 database $1"; }
# each clock is 2 to 6 seconds after the given moment
clocks_since() {
  local name day time ahead
  ref now 2>/dev/null | while read -r name day time; do
    ahead=$(($(date -ud "$day $time" +%s) - $(date -ud "$1" +%s)))
    if [ $ahead -ge 2 ] && [ $ahead -le 6 ]; then echo "$name runs"; else echo "$name $day $time"; fi
  done | tr '\n' ' '
}

round() {
  local n=$1
  ref up --clock 2026-03-01T09:30:00+08:00 >"$tmp/up$n" 2>&1 || { echo "up failed, its last lines:"; tail -5 "$tmp/up$n"; }
  docker exec "panel-$PANEL_SLOT-ref-db" mariadb-dump --skip-ssl --skip-dump-date -h127.0.0.1 -usspanel -preference sspanel >"$tmp/dump$n" 2>&1
  item "round $n, from nothing: ping answers" "$(get $host $key)" '{"ret":1,"msg":"Pong? Pong!"} 200'
  item "round $n: a wrong key is refused" "$(get $host wrong)" '{"ret":0,"msg":"Invalid request."} 401'
  item "round $n: a wrong Host is refused" "$(get other.example.com $key)" '{"ret":0,"msg":"Invalid request."} 401'
  item "round $n: clock frozen at the given moment" "$(clocks)" "$(all_three '2026-03-01 09:30:00')"
  item "round $n: the Date header has that moment too" "$(date_header)" 'Sun, 01 Mar 2026 01:30:00 GMT'
  item "round $n: a page of several templates answers with the clock frozen" "$(page)" 200
  sleep 1
  item "round $n: clock still there a second later" "$(clocks)" "$(all_three '2026-03-01 09:30:00')"
  ref clock 2031-12-31T15:59:59Z >/dev/null 2>&1
  item "round $n: clock moved forward, given in UTC" "$(clocks)" "$(all_three '2031-12-31 23:59:59')"
  ref clock 2025-02-28T23:00:00 >/dev/null 2>&1
  item "round $n: clock moved back, given in local time" "$(clocks)" "$(all_three '2025-02-28 23:00:00')"
  ref clock 2026-06-30T23:59:58+08:00 --running >/dev/null 2>&1; sleep 2
  item "round $n: clock running from the given moment" "$(clocks_since '2026-06-30 23:59:58')" 'web runs cli runs database runs '
  ref down >/dev/null 2>&1
  item "round $n: down leaves nothing" "$(docker ps -aq --filter "name=panel-$PANEL_SLOT-ref-"; ls -d "$PANEL_SRC/../reference/ref" 2>/dev/null)" ''
}

ref suite a >"$tmp/suite-a" 2>&1 & a=$!
ref suite b >"$tmp/suite-b" 2>&1 & b=$!
round 1
round 2
# one line with all the settings shows that the copies are of a real database
item "both rounds built the same database" "$(cmp "$tmp/dump1" "$tmp/dump2" 2>&1 && grep -c '^INSERT INTO .config. ' "$tmp/dump1")" 1
item "versions are those in versions.json" "$(ref versions 2>&1 >/dev/null)" ''
wait $a $b
# what a run says: the tests that differ, then how many
said() { sed 's/^suite: .*; //' "$tmp/suite-$1"; }
item "suite, first run: equal to the baseline" "$(said a)" '0 different from the baseline'
item "suite, second run: equal to the baseline" "$(said b)" '0 different from the baseline'
out=$PANEL_SRC/v2/.out/reference
item "suite: both runs gave the same list" "$(cmp "$out/suite-a/results.json" "$out/suite-b/results.json" 2>&1 && echo same)" same
tail -1 "$tmp/suite-a"

echo "RESULT reference pass=$([ $ok = $all ] && echo true || echo false) score=$ok/$all"
[ $ok = $all ]
