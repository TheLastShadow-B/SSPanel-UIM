#!/usr/bin/env bash
# The reference panel: the old PHP panel, unchanged, in a pinned environment with a clock we set.
# Runs on the test machine, outside a container: v2/bin/panel reference <command>. See README.md.
set -euo pipefail
umask 022

old_commit=9175298e1d1af187233d2b620628f6d8a3b5778f
export LC_ALL=C.UTF-8 TZ=Asia/Shanghai # the old panel's default zone; the database runs in it too, as on a server set up for the panel
suite_clock=2026-12-15T12:00:00+08:00
mirror=/srv/panel/cache/repo.git
redis_image=redis:7.4.12-bookworm@sha256:19f8c410eb398a34e767a57c9fd37cb9fb6e8c7b34439db8e8b856d861c10669
here=$(cd "$(dirname "$0")" && pwd)
port=$((PANEL_PORT_BASE + 10))
state=$(dirname "$PANEL_SRC")/reference # this slot's clock and settings files
panel=${REFERENCE_SET:-ref} # record.sh may have a panel of its own beside the one that you started
out=$PANEL_SRC/v2/.out/reference # detailed results; `panel run --pull v2/.out/reference -- true` brings them back

die() { echo "reference: $*" >&2; exit 1; }

usage() {
  cat <<TXT
Usage: panel reference <command>

  up [--clock <time> | --clock-running <time>]
                            start a new, empty panel; without an option it has the real time
  clock <time> [--running]  set the clock of the running panel: frozen, or going on from there
  now                       what time it is for PHP behind the web server, PHP on the command line and the database
  xcat <arguments>          run the old panel's command line program
  down                      remove the panel and its data
  suite [<name>]            run the old test suite in its own database and compare with the baseline
  versions                  print the versions of everything in use and compare with versions.json
  record <group>            record what the panel answers and writes; see v2/docs/recordings.md
  coverage                  record everything, and say which lines of the old code ran
  php <script> [<arguments>]
                            run a PHP script of this worktree with the old panel's code and packages in /app

<time> is an ISO time such as 2026-03-01T09:30:00+08:00; without a zone it is in $TZ.
The panel answers on http://127.0.0.1:$port to the Host panel.example.com.
TXT
}

# --- images ----------------------------------------------------------------

image() { # image <target>: the image's name; builds all three when they are not there yet
  echo "panel-reference-$1:$(cat "$here"/image/* <(echo $old_commit) | sha1sum | cut -c1-12)"
}

build() {
  local dir target jobs=()
  docker image inspect "$(image panel)" "$(image suite)" "$(image database)" >/dev/null 2>&1 && return
  exec 6>/srv/panel/cache/reference-build.lock; flock 6
  dir=$(mktemp -d)
  cp "$here"/image/* "$dir/"
  # the tracked settings of the old test suite stay out: the suite gets config.test.php instead
  git --git-dir=$mirror archive $old_commit | tar --delete config/.config.test.php >"$dir/panel.tar"
  for target in panel suite database; do
    docker build --progress plain --target $target -t "$(image $target)" "$dir" >"$dir/$target.log" 2>&1 & jobs+=($!)
  done
  for target in panel suite database; do
    wait "${jobs[0]}" || { tail -30 "$dir/$target.log" >&2; rm -rf "$dir"; die "the image $target could not be built"; }
    jobs=("${jobs[@]:1}")
  done
  rm -rf "$dir"
  flock -u 6
}

# --- clock -----------------------------------------------------------------

# The clock of a set of containers is one file that all of them read at every look at the clock:
# "1772328600" is a frozen moment, "+3600.5" a clock that runs, so many seconds ahead of the real one.
set_clock() { # set_clock <directory> <time or empty> <frozen|running>
  local dir=$1 time=$2 mode=$3 at=+0
  if [ -n "$time" ]; then
    case $time in [0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T*) ;; *) die "not an ISO time: $time" ;; esac
    at=$(date -d "$time" +%s 2>/dev/null) || die "not an ISO time: $time"
    [ "$mode" = frozen ] || at=$(awk -v at="$at" -v now="$(date +%s.%N)" 'BEGIN { printf "%+.6f", at - now }')
  fi
  mkdir -p "$dir"
  echo "$at" >"$dir/new"
  mv "$dir/new" "$dir/now" # in one step: nobody reads half a file
}

# --- containers ------------------------------------------------------------

# One set of containers shares one network address, so that inside it every service is on
# 127.0.0.1, as on a server that holds the whole panel. The first container owns the address.
start() { # start <set> <service> <memory> <docker run arguments>
  local set=$1 service=$2 memory=$3; shift 3
  docker run -d --init --name "panel-$PANEL_SLOT-$set-$service" --label panel.slot="$PANEL_SLOT" --label panel.reference="$set" \
    --memory "$memory" --memory-swap "$memory" -v "$state/$set/clock:/clock:ro" "$@" >/dev/null
}
in_set() { local name=panel-$PANEL_SLOT-$1-$2; shift 2; docker exec "$name" "$@"; }

# The data of both services lives in memory: every start is a start from nothing.
start_redis() { # start_redis <set> <service that owns the address>
  start "$1" redis 64m --network "container:panel-$PANEL_SLOT-$1-$2" --tmpfs /data $redis_image redis-server --bind 127.0.0.1 --save '' --appendonly no
}
# thread-cache-size=0: with a frozen clock MariaDB adds a microsecond per statement, counted from the
# start of a session; without kept threads every connection starts at the moment itself.
start_database() { # start_database <set> <database, also the account> <docker run arguments>
  local set=$1 name=$2; shift 2
  start "$set" db 640m "$@" --tmpfs /var/lib/mysql -e TZ=$TZ -e MARIADB_INITDB_SKIP_TZINFO=1 -e MARIADB_ROOT_PASSWORD=reference \
    -e MARIADB_DATABASE="$name" -e MARIADB_USER="$name" -e MARIADB_PASSWORD=reference "$(image database)" \
    --collation-server=utf8mb4_unicode_ci --skip-ssl --skip-log-bin --innodb-log-file-size=32M --thread-cache-size=0
}

remove() { # remove <set>
  local ids
  ids=$(docker ps -aq --filter label=panel.slot="$PANEL_SLOT" --filter label=panel.reference="$1")
  # shellcheck disable=SC2086
  [ -z "$ids" ] || docker rm -fv $ids >/dev/null
  rm -rf "${state:?}/$1"
}

wait_for() { # wait_for <what> <command>: up to half a minute
  local what=$1 said=''; shift
  for _ in $(seq 150); do if said=$("$@" 2>&1); then return; fi; sleep 0.2; done
  die "$what did not start: $said"
}

# --- the panel -------------------------------------------------------------

sql() { in_set "$panel" db mariadb --skip-ssl -h127.0.0.1 -usspanel -preference sspanel -N -B -e "$1"; }
xcat() { docker exec -u www-data "panel-$PANEL_SLOT-$panel-web" php xcat "$@"; }
now() {
  echo "web $(in_set "$panel" web curl -sS -m 10 http://127.0.0.1:81/now.php)"
  echo "cli $(docker exec -u www-data "panel-$PANEL_SLOT-$panel-web" php /opt/reference/now.php)"
  echo "database $(sql 'SELECT NOW()')"
}

up() {
  local time='' mode=frozen log=$state/$panel/setup.log newest mounts address=()
  case ${1:-} in
    '') ;;
    --clock) time=${2:?a time is missing} ;;
    --clock-running) time=${2:?a time is missing} mode=running ;;
    *) die "unknown option for up: $1" ;;
  esac
  build
  remove "$panel"
  # MariaDB measures its timers while it starts and waits for the clock to move, so it is frozen after that
  set_clock "$state/$panel/clock" "$time" running
  read -ra mounts <<<"${REFERENCE_MOUNTS:-}" # from record.sh
  cp "$here/config.php" "$state/$panel/config.php"
  chmod a+r "$state/$panel/config.php"
  [ "$panel" != ref ] || address=(-p "127.0.0.1:$port:80")
  start "$panel" web 512m --network "$PANEL_NETWORK" "${address[@]}" \
    -v "$state/$panel/config.php:/app/config/.config.php:ro" "${mounts[@]}" "$(image panel)"
  start_redis "$panel" web
  start_database "$panel" sspanel --network "container:panel-$PANEL_SLOT-$panel-web"
  wait_for "the database" sql 'SELECT 1'
  set_clock "$state/$panel/clock" "$time" "$mode"
  { xcat Migration new && xcat Migration latest && xcat Tool importSetting; } >"$log" 2>&1 || die "the database could not be built: $(tail -5 "$log")"
  # xcat ends with 0 even when it did nothing, so look at the result
  newest=$(in_set "$panel" web ls db/migrations | sort | tail -1 | cut -d- -f1)
  [ "$(sql "SELECT value FROM config WHERE item = 'db_version'")" = "$newest" ] || die "the database is not at version $newest: $(tail -5 "$log")"
  wait_for "the web server" in_set "$panel" web curl -fsS -m 5 http://127.0.0.1:81/now.php
  # a running clock starts when the panel is ready, not when the work on it began
  [ $mode = frozen ] || set_clock "$state/$panel/clock" "$time" running
  echo "the reference panel is up on http://127.0.0.1:$port (Host: panel.example.com)"
  now
}

clock() {
  local mode=frozen
  [ -n "${1:-}" ] || die "a time is missing"
  case ${2:-} in '') ;; --running) mode=running ;; *) die "unknown option for clock: $2" ;; esac
  [ -d "$state/$panel/clock" ] || die "the reference panel is not up"
  set_clock "$state/$panel/clock" "$1" $mode
  now
}

# --- the old test suite ----------------------------------------------------

pest() { timeout 300 docker exec "panel-$PANEL_SLOT-$1-php" vendor/bin/pest --colors=never "${@:2}"; }

suite() {
  local name=${1:-run} set results file part
  case $name in *[!a-z0-9]*) die "bad name for a suite run: $name" ;; esac
  set=suite-$name results=$out/suite-$name
  build
  rm -rf "$results"; mkdir -p "$results"
  # shellcheck disable=SC2064
  trap "remove $set" EXIT
  remove "$set"
  # this set has no network: what a test finds cannot depend on the outside
  set_clock "$state/$set/clock" "$suite_clock" running
  cp "$here/config.test.php" "$state/$set/config.test.php"
  chmod a+r "$state/$set/config.test.php"
  start_database "$set" sspanel_test --network none
  start_redis "$set" db
  start "$set" php 512m --network "container:panel-$PANEL_SLOT-$set-db" \
    -v "$state/$set/config.test.php:/app/config/.config.test.php:ro" "$(image suite)" sleep infinity
  wait_for "the database" in_set "$set" db mariadb --skip-ssl -h127.0.0.1 -usspanel_test -preference sspanel_test -e 'SELECT 1'
  set_clock "$state/$set/clock" "$suite_clock" running
  # The unit tests run in one process, as in the old CI. Each other file has its own,
  # so that a file that ends its process does not take the results of the rest with it.
  pest "$set" --list-tests >"$results/list.txt" 2>&1 || die "the suite cannot list its tests; see $results/list.txt"
  for file in tests/Unit $(in_set "$set" php find tests/Feature tests/Integration -name '*Test.php' | sort); do
    part=$(basename "$file" .php)
    pest "$set" --no-coverage --log-junit "/tmp/$part.xml" "$file" >"$results/$part.log" 2>&1 || true
    in_set "$set" php cat "/tmp/$part.xml" >"$results/$part.junit.xml" 2>/dev/null || true
  done
  python3 -I "$here/suite-results.py" "$results" "$here/suite-baseline.json"
}

# --- versions --------------------------------------------------------------

versions() {
  local mariadb redis libfaketime
  build
  mkdir -p "$out"
  mariadb=$(docker run --rm "$(image database)" mariadbd --version | sed 's/.* Ver \([^ ]*\).*/\1/')
  redis=$(docker run --rm $redis_image redis-server --version | sed 's/.* v=\([^ ]*\).*/\1/')
  libfaketime=$(sed -n 's#.*libfaketime/archive/refs/tags/v\(.*\)\.tar\.gz .*#\1#p' "$here/image/Dockerfile")
  docker run --rm "$(image panel)" php /opt/reference/versions.php \
    commit=$old_commit mariadb="$mariadb" redis="$redis" libfaketime="$libfaketime" >"$out/versions.json"
  cat "$out/versions.json"
  diff "$here/versions.json" "$out/versions.json" >&2 || die "these are not the versions in v2/tools/reference/versions.json"
}

# --- a script --------------------------------------------------------------

# Standard input reaches the script when another script of the test machine calls this one; `panel`
# closes it on the way. The worktree is in /work, read-only, and what is written to v2/.out stays.
php() {
  local script=${1:-}
  case $script in ''|/*|*..*) die "not a script inside the worktree: $script" ;; esac
  shift
  build
  mkdir -p "$PANEL_SRC/v2/.out"
  docker run --rm -i --network none --label panel.slot="$PANEL_SLOT" --memory 1g --memory-swap 1g \
    -v "$PANEL_SRC:/work:ro" -v "$PANEL_SRC/v2/.out:/work/v2/.out" "$(image panel)" php "/work/$script" "$@"
}

case ${1:-} in
  up|clock|now|suite|xcat|versions|php) cmd=$1; shift; "$cmd" "$@" ;;
  down) remove "$panel"; echo "the reference panel is gone" ;;
  record|coverage) exec bash "$here/record.sh" "$@" ;;
  ''|help|-h|--help) usage ;;
  *) usage >&2; die "unknown command: $1" ;;
esac
