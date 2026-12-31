#!/usr/bin/env bash
# The local copy: the whole new panel with made-up data, a mailbox and a clock that can be moved.
# Runs on the test machine, outside a container: v2/bin/panel up, down, clock, now. See v2/docs/local-copy.md.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
port=$((PANEL_PORT_BASE + 11))
mail_port=$((PANEL_PORT_BASE + 12))
url=http://localhost:$port # what the panel calls itself: open exactly this address
state=$(dirname "$PANEL_SRC")/copy # the clock, the built web apps and the lock of this slot's copy
panel=panel-$PANEL_SLOT-copy-panel
mail=panel-$PANEL_SLOT-copy-mail
database=${PANEL_DB_PREFIX}copy
keys=${PANEL_REDIS_PREFIX}copy:
# v1.35.1; without the settings of a relay it passes no mail on
mail_image=axllent/mailpit@sha256:1f1a10999bb1ff72519f4d2693b1e08d878dd90f3beeb6abb5ecf1889f960721

die() { echo "panel: $*" >&2; exit 1; }

usage() {
  cat <<TXT
Usage: panel <command>

  up [--clock <time>] [--data <file>]   start a new copy in place of the one that is there. With --clock, the clock stands
                                        still at that time; without it, it starts at the moment of the made-up data and
                                        runs. The file is a dataset (v2/docs/database.md), named from the root of the
                                        worktree; with it, the clock has the real time unless --clock says otherwise
  down                                  remove the copy and everything that belongs to it
  clock <time> [--running]              move the clock: it stands still there, or goes on from there
  now                                   what time it is for the panel

<time> is an ISO time such as 2026-03-01T09:30:00+08:00; without a zone it is in the panel's own.
TXT
}

# All containers of a copy carry the slot's label, so that `slot clean` finds them.
start() { # start <name> <memory> <docker run arguments>
  local name=$1 memory=$2; shift 2
  docker run --init --name "$name" --network "$PANEL_NETWORK" --label panel.slot="$PANEL_SLOT" --label panel.copy=1 \
    --memory "$memory" --memory-swap "$memory" --pids-limit 1024 "$@"
}

# What a container needs that works with the copy: the code, its state, and where everything is.
with_copy() {
  settings=(-w /work -v "$PANEL_SRC:/work" -v "$state:/copy" -e PANEL_SLOT -e PANEL_INSIDE=1 -e CI=1
    -e PANEL_DB_HOST -e PANEL_DB_PORT -e PANEL_DB_USER -e PANEL_DB_PASSWORD -e PANEL_TIME_ZONE=Asia/Shanghai
    -e PANEL_COPY_DATABASE="$database" -e PANEL_COPY_DIR=/copy -e PANEL_COPY_CLOCK=/copy/clock/now
    -e PANEL_COPY_URL="$url" -e PANEL_COPY_MAIL_HOST="$mail" -e PANEL_COPY_MAILBOX="http://$mail:8025")
}

node_image() { bash "$here/../server/slotctl" image "$PANEL_SLOT"; }
running() { [ "$(docker inspect -f '{{.State.Running}}' "$1" 2>/dev/null)" = true ]; }
health() { curl -s -m 5 "http://127.0.0.1:$port/api/v1/health" 2>/dev/null || true; }
one_at_a_time() { mkdir -p "$(dirname "$state")"; exec 5>"$(dirname "$state")/copy.lock"; flock 5; }

remove() {
  local ids left
  ids=$(docker ps -aq --filter label=panel.slot="$PANEL_SLOT" --filter label=panel.copy=1)
  # shellcheck disable=SC2086
  [ -z "$ids" ] || docker rm -fv $ids >/dev/null
  MYSQL_PWD=$PANEL_DB_PASSWORD docker exec -e MYSQL_PWD panel-mariadb \
    mariadb -u"$PANEL_DB_USER" -e "DROP DATABASE IF EXISTS \`$database\`"
  export REDISCLI_AUTH=$PANEL_REDIS_PASSWORD
  local redis=(docker exec -i -e REDISCLI_AUTH panel-redis redis-cli --user "$PANEL_REDIS_USER" --no-auth-warning)
  left=$("${redis[@]}" --scan --pattern "$keys*" </dev/null | sed '/^$/d')
  if [ -n "$left" ]; then sed 's/^/DEL /' <<<"$left" | "${redis[@]}" >/dev/null; fi
  rm -rf "${state:?}"
}

free_port() { # free_port <port> <what for>
  [ -z "$(ss -tlnH "sport = :$1")" ] ||
    die "port $1 on the test machine, which $2 needs, is taken by something that is not this copy. \`ss -tln\` there shows it; \`panel slot info\` shows what runs in this slot"
}

up() {
  local began image arguments=("$@") said
  began=$(date +%s)
  while [ $# -gt 0 ]; do
    case $1 in --clock|--data) [ -n "${2:-}" ] || die "$1 needs a value"; shift 2 ;; *) die "unknown option for up: $1" ;; esac
  done
  one_at_a_time
  image=$(node_image)
  remove
  free_port "$port" 'the panel'
  free_port "$mail_port" 'the mailbox'
  mkdir -p "$state/clock" "$state/web" /srv/panel/cache/pnpm
  with_copy

  start "$mail" 128m -d -p "127.0.0.1:$mail_port:8025" -e MP_SMTP_AUTH_ACCEPT_ANY=true -e MP_SMTP_AUTH_ALLOW_INSECURE=true \
    -e MP_DISABLE_VERSION_CHECK=true -e MP_BLOCK_REMOTE_CSS_AND_FONTS=true -e MP_SMTP_DISABLE_RDNS=true "$mail_image" >"$state/mail.log" 2>&1 &
  local mailbox=$!
  if ! start "panel-$PANEL_SLOT-copy-prepare" 3g --rm "${settings[@]}" -v /srv/panel/cache/pnpm:/pnpm "$image" \
    v2/bin/panel up ${arguments[@]+"${arguments[@]}"} </dev/null; then
    wait $mailbox || true
    remove
    die 'the copy was not started'
  fi
  wait $mailbox || { said=$(tail -3 "$state/mail.log"); remove; die "the mailbox did not start: $said"; }

  # the same port inside as outside, so that a browser next to the panel opens the same address as the operator
  start "$panel" 512m -d -p "127.0.0.1:$port:$port" "${settings[@]}" \
    -e PANEL_ENV=development -e PANEL_HTTP_HOST=0.0.0.0 -e PANEL_HTTP_PORT="$port" -e PANEL_BASE_URL="$url" -e PANEL_WEB_DIR=/copy/web \
    -e PANEL_KEY=copy-panel-key -e PANEL_NODE_KEY=copy-node-key -e PANEL_DB_NAME="$database" \
    -e PANEL_REDIS_HOST -e PANEL_REDIS_PORT -e PANEL_REDIS_USER -e PANEL_REDIS_PASSWORD -e PANEL_REDIS_PREFIX="$keys" \
    "$image" node v2/apps/api/dev/main.ts /copy/clock/now >/dev/null || die 'the panel did not start; `panel down` removes what is there'

  local everything='{"data":{"up":true,"database":true,"redis":true}}'
  for _ in $(seq 100); do
    said=$(health)
    [ "$said" != "$everything" ] || break
    running "$panel" || break
    sleep 0.2
  done
  if [ "$said" != "$everything" ]; then
    docker logs --tail 10 "$panel" >&2 || true
    die "the panel is not ready; its health answer is: ${said:-none}. The lines above are the end of its log"
  fi
  curl -sf -m 5 -o /dev/null --retry 20 --retry-delay 1 --retry-all-errors "http://127.0.0.1:$mail_port/readyz" || die 'the mailbox does not answer'

  echo "the copy is up in $(($(date +%s) - began)) seconds"
  echo
  echo "  customers  $url/"
  echo "  operator   $url/admin/"
  echo "  health     $url/api/v1/health"
  echo "  mailbox    http://localhost:$mail_port/"
  echo
  echo "These are ports of the test machine. To open them on your own, with the SSH alias of the test machine:"
  echo "  ssh -N -L $port:127.0.0.1:$port -L $mail_port:127.0.0.1:$mail_port <alias>"
  echo "Keep the port and the name localhost as they are: the panel refuses commands from pages of another address."
}

down() { one_at_a_time; remove; echo 'the copy is gone'; }

clock_command() {
  running "$panel" || die 'no copy is running; `panel up` starts one'
  docker exec "$panel" node v2/tools/copy/src/clock-command.ts "$@"
}

status() { # one line for `panel doctor`; fails when there is a copy that does not work
  local said
  if [ -z "$(docker ps -aq --filter label=panel.slot="$PANEL_SLOT" --filter label=panel.copy=1)" ]; then echo 'not running'; return; fi
  running "$panel" || { echo 'it was started, but its panel has stopped'; return 1; }
  said=$(health)
  case $said in
    *'"database":true,"redis":true'*) ;;
    '') echo "running at $url, but it does not answer"; return 1 ;;
    *) echo "running at $url, but not everything answers: $said"; return 1 ;;
  esac
  running "$mail" || { echo "running at $url, but its mailbox has stopped"; return 1; }
  echo "running at $url, database and Redis answer"
}

# flows [<name> ...]: the tests in flows/, in a container that shares the panel's network, so that localhost is the same
flows() {
  running "$panel" || die 'no copy is running; `panel up` starts one'
  with_copy
  docker run --rm --init --network "container:$panel" --label panel.slot="$PANEL_SLOT" --label panel.copy=1 \
    --memory 3g --memory-swap 3g --shm-size 512m "${settings[@]}" "$(node_image)" \
    v2/node_modules/.bin/vitest run --config v2/tools/copy/vitest.config.ts --reporter=tap-flat "$@" </dev/null
}

case ${1:-} in
  up|down|status|flows) cmd=$1; shift; "$cmd" "$@" ;;
  clock) shift; [ -n "${1:-}" ] || die 'a time is missing'; clock_command set "$@" ;;
  now) clock_command now ;;
  ''|help|-h|--help) usage ;;
  *) usage >&2; die "unknown command: $1" ;;
esac
