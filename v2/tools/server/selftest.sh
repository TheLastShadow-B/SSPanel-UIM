#!/bin/sh
# Proves that a run has its own database and keys, and cannot reach those of another slot.
# Usage (through the runner): panel run -- sh v2/tools/server/selftest.sh [seconds to hold]
set -u
hold=${1:-3}; ok=0; all=0
export MYSQL_PWD="$PANEL_DB_PASSWORD" REDISCLI_AUTH="$PANEL_REDIS_PASSWORD"
db="mariadb -h $PANEL_DB_HOST -u $PANEL_DB_USER -N -B"
rd="redis-cli -h $PANEL_REDIS_HOST --user $PANEL_REDIS_USER --no-auth-warning"
name="${PANEL_DB_PREFIX}selftest"; mark="$PANEL_SLOT-$$-$(date +%s)"
t() { all=$((all + 1)); if [ "$2" = "$3" ]; then ok=$((ok + 1)); echo "ok    $1"; else echo "FAIL  $1: expected '$3', got '$2'"; fi; }

echo "start $(date +%T) slot $PANEL_SLOT index $PANEL_SLOT_INDEX"
$db -e "DROP DATABASE IF EXISTS $name; CREATE DATABASE $name; CREATE TABLE $name.t (v VARCHAR(200)); INSERT INTO $name.t VALUES ('$mark')"
$rd SET "${PANEL_REDIS_PREFIX}selftest" "$mark" >/dev/null
sleep "$hold"
t "own row still there" "$($db -e "SELECT v FROM $name.t")" "$mark"
t "own key still there" "$($rd GET "${PANEL_REDIS_PREFIX}selftest")" "$mark"
t "sees no other slot's database" "$($db -e 'SHOW DATABASES' | grep -v "^$PANEL_DB_PREFIX" | grep -vx information_schema)" ""
t "cannot create a database for another slot" "$($db -e 'CREATE DATABASE slot0_x' 2>&1 | grep -c 'Access denied')" 1
t "cannot write another slot's key" "$($rd SET slot0:x 1 2>&1 | grep -c NOPERM)" 1
$db -e "DROP DATABASE $name"; $rd DEL "${PANEL_REDIS_PREFIX}selftest" >/dev/null
echo "end $(date +%T)"
echo "RESULT selftest pass=$([ $ok = $all ] && echo true || echo false) score=$ok/$all"
[ $ok = $all ]
