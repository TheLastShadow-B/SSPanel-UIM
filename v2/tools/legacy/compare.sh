#!/usr/bin/env bash
# Does the new code print PHP values exactly as PHP does? Compares random values, and the settings
# the subscriptions start from, with PHP in the reference image. Runs on the test machine:
#
#   v2/bin/panel host v2/tools/legacy/compare.sh [--seed <n>] [--count <n>] [--write-cases]
#
# --seed         repeat an earlier run; without it the seed is new, and printed
# --count        values for each function, 40000 without it, which takes about a minute
# --write-cases  also renew the file of `panel check legacy`; it goes to v2/.out/legacy-cases.json
#
# compare.ts asks and answer.php answers. They run in two containers, joined by two pipes.
set -euo pipefail

here=v2/tools/legacy
node_file=v2/tools/server/images/node.Dockerfile
node_image=panel-node:$(sha1sum $node_file | cut -c1-12) # the name slotctl gives it
docker image inspect "$node_image" >/dev/null 2>&1 || docker build -q -t "$node_image" - <$node_file >&2

pipes=$(mktemp -d)
name=panel-$PANEL_SLOT-compare-$$
trap 'docker rm -f "$name" >/dev/null 2>&1 || true; kill $(jobs -p) 2>/dev/null || true; rm -rf "$pipes"' EXIT
mkfifo "$pipes/questions" "$pipes/answers"

bash v2/tools/reference/reference.sh php $here/answer.php <"$pipes/questions" >"$pipes/answers" &

status=0
timeout --kill-after=10 900 docker run --rm --init --name "$name" --network panel --label panel.slot="$PANEL_SLOT" \
  --memory 3g --memory-swap 3g -e PANEL_INSIDE=1 -e CI=1 -v "$PANEL_SRC:/work" -v "$pipes:/pipes" -v /srv/panel/cache/pnpm:/pnpm -w /work \
  "$node_image" node $here/main.ts "$@" || status=$?
exit $status
