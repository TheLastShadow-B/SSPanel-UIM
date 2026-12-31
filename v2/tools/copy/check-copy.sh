#!/usr/bin/env bash
# Does the local copy work from start to end? One line per item, then the RESULT line.
# Run it from the root of the worktree: v2/bin/panel host v2/tools/copy/check-copy.sh
#
# It replaces the slot's copy and its reference panel, and removes both at the end. The reference panel is there for the
# stand-in node: the new panel does not answer nodes yet.
set -uo pipefail

here=$(cd "$(dirname "$0")" && pwd)
copy() { bash "$here/copy.sh" "$@"; }
ref() { bash "$here/../reference/reference.sh" "$@"; }
url=http://127.0.0.1:$((PANEL_PORT_BASE + 11))
mailbox=http://127.0.0.1:$((PANEL_PORT_BASE + 12))
start=$(date +%s)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

ok=0 all=0
item() { # item <what> <got> <expected, a pattern>
  all=$((all + 1))
  # shellcheck disable=SC2053
  if [[ $2 == $3 ]]; then ok=$((ok + 1)); echo "ok    $1"; else echo "FAIL  $1"; echo "      got      ${2:-nothing}"; echo "      expected ${3:-nothing}"; fi
}

# every test of a flow is one item
flows() { # flows <output of the test runner> <how many tests there must be>
  local line found=0
  while IFS= read -r line; do
    case $line in
      'ok '*) found=$((found + 1)); item "$(sed -E 's/^ok [0-9]+ - //; s/ # time=.*//' <<<"$line")" yes yes ;;
      'not ok '*) found=$((found + 1)); item "$(sed -E 's/^not ok [0-9]+ - //; s/ # time=.*//' <<<"$line")" "$(sed -n '/^ *error:/,/^ *\.\.\./p' "$1" | head -12)" 'it passes' ;;
    esac
  done <"$1"
  [ $found = "$2" ] || item "all $2 tests of $(basename "$1") ran" "$found: $(tail -5 "$1")" "$2"
}

# what a copy leaves behind: containers, ports, its database, its keys, its folder
left() {
  docker ps -aq --filter label=panel.slot="$PANEL_SLOT" --filter label=panel.copy=1 | sed 's/^/container /'
  ss -tlnH "sport = :$((PANEL_PORT_BASE + 11)) or sport = :$((PANEL_PORT_BASE + 12))" | sed 's/^/port /'
  MYSQL_PWD=$PANEL_DB_PASSWORD docker exec -e MYSQL_PWD panel-mariadb mariadb -u"$PANEL_DB_USER" -N -B -e "SHOW DATABASES LIKE '${PANEL_DB_PREFIX/_/\\_}copy'" | sed 's/^/database /'
  REDISCLI_AUTH=$PANEL_REDIS_PASSWORD docker exec -e REDISCLI_AUTH panel-redis redis-cli --user "$PANEL_REDIS_USER" --no-auth-warning --scan --pattern "${PANEL_REDIS_PREFIX}copy:*" | sed '/^$/d; s/^/key /'
  [ ! -e "$PANEL_SRC/../copy" ] || echo 'folder copy'
}

copy down >"$tmp/down" 2>&1
item 'nothing of a copy is there before' "$(left 2>&1)" ''
ref up --clock 2026-03-01T09:30:00+08:00 >"$tmp/ref" 2>&1 & reference=$!

copy up --clock 2026-03-01T09:30:00+08:00 >"$tmp/up" 2>&1
item 'up ends well' "$? $(tail -3 "$tmp/up")" '0 *'
seconds=$(sed -n 's/.* up in \([0-9]*\) seconds.*/\1/p' "$tmp/up")
item 'up takes less than 30 seconds' "$([ "${seconds:-99}" -lt 30 ] && echo yes || echo "${seconds:-unknown}")" yes
item 'up prints the address to open' "$(cat "$tmp/up")" "*http://localhost:$((PANEL_PORT_BASE + 11))/*"

copy flows open mail >"$tmp/flows" 2>&1 & running=$!
item 'the health answer: database and Redis answer' "$(curl -s -m 5 "$url/api/v1/health")" '{"data":{"up":true,"database":true,"redis":true}}'
item 'doctor sees the copy' "$(bash "$here/../server/slotctl" doctor "$PANEL_SLOT" 2>&1 | grep 'local copy')" 'ok *database and Redis answer*'
item 'now: the clock stands still where up put it' "$(copy now 2>&1)" '*2026-03-01T09:30:00+08:00*stands still*'
copy clock 2031-12-31T23:59:58 --running >"$tmp/clock" 2>&1; sleep 2
item 'clock: the program sees the new time, and it runs' "$(copy now 2>&1)" '*2032-01-01T00:00:0?+08:00*runs*'
item 'clock: a time that is none is refused' "$(copy clock tomorrow 2>&1)" '*not a time*'
item 'the mailbox has a page' "$(curl -s -m 5 -o /dev/null -w '%{http_code}' "$mailbox/")" 200
wait $running; flows "$tmp/flows" 5

wait $reference
item 'the reference panel is up' "$? $(head -1 "$tmp/ref")" '0 *'
copy flows node >"$tmp/node" 2>&1; flows "$tmp/node" 1

ref down >"$tmp/ref-down" 2>&1 & going=$!
copy down >"$tmp/down" 2>&1
item 'down ends well' "$? $(tail -1 "$tmp/down")" '0 *'
item 'down leaves nothing' "$(left 2>&1)" ''
item 'doctor says that no copy is running' "$(bash "$here/../server/slotctl" doctor "$PANEL_SLOT" 2>&1 | grep 'local copy')" 'ok *not running*'
wait $going

echo "up took ${seconds:-?} seconds, the whole check $(($(date +%s) - start))"
echo "RESULT copy pass=$([ $ok = $all ] && echo true || echo false) score=$ok/$all"
[ $ok = $all ]
