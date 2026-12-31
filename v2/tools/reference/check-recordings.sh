#!/usr/bin/env bash
# Does the old panel still answer and write what v2/recordings says?
# Run it from the root of the worktree: v2/bin/panel host v2/tools/reference/check-recordings.sh [<seed>]
#
# Records every group twice, each time on a new panel, and compares the two with each other and with v2/recordings.
# The first time PHP also writes down which lines of the old code run. With another seed than the one of
# v2/recordings, only the two are compared with each other.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
seed=${1:-$(cat "$here/recorder/seed")}
first=v2/.out/recordings-first second=v2/.out/recordings-second
fail() { echo "RESULT check-recordings pass=false score=0/1"; exit 1; }

# Both at the same time, each on a panel of its own: together at most 4.5 GB, and half of the time.
again() { # again <the panel's name> <where to> <record arguments>
  local panel=$1 out=$2; shift 2
  REFERENCE_SET=$panel RECORDINGS_OUT=$out bash "$here/record.sh" record all --seed "$seed" "$@" >"$out.log" 2>&1
}
mkdir -p v2/.out
again record-1 $first --coverage & one=$!
again record-2 $second & two=$!
wait $one && ok=1 || ok=0
wait $two || ok=0
echo "first time"; cat $first.log
echo "second time"; cat $second.log
[ $ok = 1 ] || fail
echo
committed=v2/recordings
[ "$seed" = "$(cat "$here/recorder/seed")" ] || committed=''
bash "$here/record.sh" report $first $second $committed
