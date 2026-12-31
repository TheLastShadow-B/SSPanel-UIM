#!/usr/bin/env bash
# Records what the old panel answers and writes. Called by reference.sh; see v2/docs/recordings.md.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
state=$(dirname "$PANEL_SRC")/reference/ref/clock # the one folder that all containers of the panel read
web=panel-$PANEL_SLOT-ref-web
out=v2/.out/recordings # ignored by git, and not touched when the worktree is sent again
moment=2026-03-01T09:30:00+08:00

die() { echo "record: $*" >&2; exit 1; }
usage() {
  cat <<TXT
Usage: panel reference record <group>... [--seed <n>] [--reuse]

Starts a new reference panel, records the groups into $out/<group>/ and removes the panel.
  --seed <n>  the seed of the data; without it, the one that the committed recordings use
  --reuse     record on the panel that is up already, and leave it there
TXT
}

# The recorder is in a container and cannot start a program in another one. So it writes the words of
# a job into one pipe and reads the exit code from the other.
serve_jobs() {
  local words code
  while read -r words <"$state/job"; do
    code=0
    # shellcheck disable=SC2086
    docker exec -u www-data "$web" php xcat $words >"$state/../job.log" 2>&1 </dev/null || code=$?
    echo $code >"$state/job-done"
  done
}

jobs='' own=''
clean_up() {
  [ -z "$jobs" ] || kill "$jobs" 2>/dev/null || true
  [ -z "$own" ] || bash "$here/reference.sh" down >/dev/null
}

record() {
  local seed='' reuse='' groups=()
  while [ $# -gt 0 ]; do
    case $1 in
      --seed) seed=${2:-}; shift; case $seed in ''|*[!0-9]*) die "--seed needs a number" ;; esac ;;
      --reuse) reuse=1 ;;
      -h|--help) usage; return ;;
      -*) usage >&2; die "unknown option: $1" ;;
      *) groups+=("$1") ;;
    esac
    shift
  done
  [ ${#groups[@]} -gt 0 ] || { usage >&2; die "name a group"; }
  seed=${seed:-$(cat "$here/recorder/seed")}

  trap clean_up EXIT
  if [ -z "$reuse" ]; then
    own=1
    chmod a+r "$here/recorder/php.ini" # PHP reads it as another user
    REFERENCE_INI=$here/recorder/php.ini bash "$here/reference.sh" up --clock $moment >/dev/null
  fi
  rm -f "$state/job" "$state/job-done"
  mkfifo "$state/job" "$state/job-done"
  serve_jobs & jobs=$!
  docker run --rm --init --network "container:$web" --label panel.slot="$PANEL_SLOT" --memory 1g \
    -v "$PANEL_SRC:/work" -v /srv/panel/cache/pnpm:/pnpm -v "$state:/clock" -w /work \
    "panel-node:$(sha1sum "$PANEL_SRC/v2/tools/server/images/node.Dockerfile" | cut -c1-12)" \
    node v2/tools/reference/recorder/src/main.ts /clock "$out" "$seed" "${groups[@]}"
}

cmd=${1:-}; shift || true
case $cmd in
  record) record "$@" ;;
  *) die "unknown command: $cmd" ;;
esac
