#!/usr/bin/env bash
# Sends the source of XrayR, the program on the nodes, from your own machine to this worktree's slot on the test machine.
# It stays outside of the worktree there, and nothing of it is ever a file of this repository.
#
#   v2/tools/node-program/bring-source.sh <folder of a clone of XrayR> [<commit>]
#
# Written for bash 3.2, the version macOS ships.
set -euo pipefail

root=$(cd "$(dirname "$0")/../../.." && pwd -P)
die() { echo "bring-source: $*" >&2; exit 2; }

folder=${1:-}
[ -n "$folder" ] || die 'name the folder of a clone of XrayR'
commit=$(git -C "$folder" rev-parse --verify "${2:-HEAD}^{commit}") || die "no such commit there: ${2:-HEAD}"
host=${PANEL_HOST:-$(git -C "$root" config --get panel.host || true)}
[ -n "$host" ] || die 'no test machine set; export PANEL_HOST=<ssh alias>'
slot=$("$root/v2/bin/panel" slot name)

# in one step: a build that runs at the same moment reads the old source or the new one
git -C "$folder" archive --format=tar.gz "$commit" |
  ssh -o BatchMode=yes -o ConnectTimeout=15 "$host" "cd / && runuser -u panel -- bash -c 'umask 027
    here=/srv/panel/slots/$slot/node-program
    mkdir -p \$here/source && cat >\$here/source/new && mv \$here/source/new \$here/source/$commit.tar.gz && echo $commit >\$here/source/commit
    du -h \$here/source/$commit.tar.gz'"
echo "XrayR at $commit is in the slot $slot"
