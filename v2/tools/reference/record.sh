#!/usr/bin/env bash
# Records what the old panel answers and writes. Called by reference.sh; see v2/docs/recordings.md.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
panel=${REFERENCE_SET:-ref} # the name of the panel to record on; see reference.sh
state=$(dirname "$PANEL_SRC")/reference/$panel/clock # the one folder that all containers of the panel read
web=panel-$PANEL_SLOT-$panel-web
measured=$(dirname "$PANEL_SRC")/reference/coverage
out=${RECORDINGS_OUT:-v2/.out/recordings} # ignored by git, and not touched when the worktree is sent again
moment=2026-03-01T09:30:00+08:00

die() { echo "record: $*" >&2; exit 1; }
usage() {
  cat <<TXT
Usage: panel reference record <group>... [--seed <n>] [--coverage | --reuse]

Starts a new reference panel, records the groups into $out/<group>/ and removes the panel. "all" stands for
every group.
  --seed <n>  the seed of the data; without it, the one that the committed recordings use
  --coverage  also write down which lines of the old code run, into $out/coverage.txt; it takes longer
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

in_node() { # in_node <docker run arguments> -- <node arguments>
  local options=()
  while [ "$1" != -- ]; do options+=("$1"); shift; done; shift
  docker run --rm --init --label panel.slot="$PANEL_SLOT" --memory 1g -v "$PANEL_SRC:/work" -v /srv/panel/cache/pnpm:/pnpm -w /work \
    "${options[@]}" "panel-node:$(sha1sum "$PANEL_SRC/v2/tools/server/images/node.Dockerfile" | cut -c1-12)" node "$@"
}

jobs='' own=''
clean_up() {
  [ -z "$jobs" ] || kill "$jobs" 2>/dev/null || true
  [ -z "$own" ] || bash "$here/reference.sh" down >/dev/null
}

record() {
  local seed='' reuse='' coverage='' groups=() ini=$here/recorder/php.ini mounts=()
  while [ $# -gt 0 ]; do
    case $1 in
      --seed) seed=${2:-}; shift; case $seed in ''|*[!0-9]*) die "--seed needs a number" ;; esac ;;
      --reuse) reuse=1 ;;
      --coverage) coverage=1 ;;
      -h|--help) usage; return ;;
      -*) usage >&2; die "unknown option: $1" ;;
      *) groups+=("$1") ;;
    esac
    shift
  done
  [ ${#groups[@]} -gt 0 ] || { usage >&2; die "name a group"; }
  [ -z "$reuse" ] || [ -z "$coverage" ] || die "--coverage needs a panel of its own"
  seed=${seed:-$(cat "$here/recorder/seed")}

  trap clean_up EXIT
  if [ -z "$reuse" ]; then
    own=1
    if [ -n "$coverage" ]; then
      ini=$here/recorder/coverage/coverage.ini
      rm -rf "$measured"; mkdir -p "$measured"; chmod a+rwx "$measured"
      mounts=(-v "$here/recorder/coverage:/recorder:ro" -v "$measured:/coverage")
    fi
    # PHP reads these as another user
    chmod a+r "$here"/recorder/php.ini "$here"/recorder/coverage/*; chmod a+rx "$here/recorder/coverage"
    REFERENCE_MOUNTS="-v $ini:/usr/local/etc/php/conf.d/zzz-recorder.ini:ro ${mounts[*]}" \
      bash "$here/reference.sh" up --clock $moment >/dev/null
    [ -z "$coverage" ] || docker exec "$web" php /recorder/lines.php >"$measured/lines.json"
  fi
  # what config.php says when no recording changes it
  rm -f "$state/config.json"
  docker exec "$web" php -r 'require "/app/config/.config.php"; echo json_encode($_ENV, JSON_THROW_ON_ERROR);' >"$state/usual.json"
  rm -f "$state/job" "$state/job-done"
  mkfifo "$state/job" "$state/job-done"
  serve_jobs & jobs=$!
  mounts=(-v "$state:/clock")
  [ -z "$coverage" ] || mounts+=(-v "$measured:/coverage")
  in_node --network "container:$web" "${mounts[@]}" -- \
    v2/tools/reference/recorder/src/main.ts /clock "$out" "$seed" "${groups[@]}"
}

cmd=${1:-}; shift || true
case $cmd in
  record) record "$@" ;;
  coverage) record all --coverage "$@"; in_node -- v2/tools/reference/recorder/src/report.ts "$out" ;;
  report) in_node -- v2/tools/reference/recorder/src/report.ts "$@" ;; # for check-recordings.sh
  *) die "unknown command: $cmd" ;;
esac
