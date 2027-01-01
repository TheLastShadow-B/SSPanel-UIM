#!/usr/bin/env bash
# Builds XrayR from the source that bring-source.sh put into the slot, and keeps the program for the next run.
# Runs on the test machine, outside a container; run.sh calls it. The last line it prints is the path of the program.
set -euo pipefail

# Go at the version that XrayR's go.mod names as its toolchain
go_image=golang:1.26.2-bookworm@sha256:47ce5636e9936b2c5cbf708925578ef386b4f8872aec74a67bd13a627d242b19
go_version=go1.26.2
here=$(dirname "$PANEL_SRC")/node-program
die() { echo "node-program: $*" >&2; exit 2; }

commit=$(cat "$here/source/commit" 2>/dev/null) ||
  die "XrayR's source is not in this slot. Send it from your own machine: v2/tools/node-program/bring-source.sh <folder of XrayR>"
program=$here/program/$commit/XrayR
if [ ! -x "$program" ]; then
  wanted=$(tar -xzOf "$here/source/$commit.tar.gz" go.mod | sed -n 's/^toolchain //p')
  [ "$wanted" = "$go_version" ] || die "XrayR's go.mod wants ${wanted:-another Go}, and this script has $go_version: change go_image and go_version"
  mkdir -p "$here/program/$commit"
  modules=panel-$PANEL_SLOT-node-program-go
  docker volume inspect "$modules" >/dev/null 2>&1 || docker volume create --label panel.slot="$PANEL_SLOT" "$modules" >/dev/null
  echo "building XrayR at $commit; the first time takes a few minutes" >&2
  # the flags are those of XrayR's own Dockerfile; the tests of XrayR's interface for this panel belong to its source
  docker run --rm --init --name "panel-$PANEL_SLOT-node-program-build" --label panel.slot="$PANEL_SLOT" --memory 4g --memory-swap 4g \
    -e CGO_ENABLED=0 -e GOTOOLCHAIN=local -e GOFLAGS=-buildvcs=false -v "$modules:/go" -e GOCACHE=/go/build-cache \
    -v "$here/source:/source:ro" -v "$here/program/$commit:/program" -w /build "$go_image" \
    bash -c "tar -xzf /source/$commit.tar.gz && go mod download && go build -trimpath -ldflags '-s -w -buildid=' -o /program/new . && mv /program/new /program/XrayR" >&2 ||
    die 'XrayR could not be built'
fi
echo "$program"
