#!/bin/bash
# Runs XrayR in its container: all nodes in one process, and beside it each kind of node that it may not manage in a
# process of its own, because one node that cannot start ends the process for all.
set -u

/program/XrayR -c /shared/nodes/config.yml >/shared/nodes/log.txt 2>&1 & nodes=$!
for try in /shared/tries/*/; do
  timeout 5 /program/XrayR -c "$try/config.yml" >"$try/log.txt" 2>&1
done &
wait $nodes
echo "$?" >/shared/nodes/ended
