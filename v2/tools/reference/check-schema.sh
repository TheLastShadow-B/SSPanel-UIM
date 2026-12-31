#!/usr/bin/env bash
# Does the baseline of the new panel build the same database as the old panel's migrations?
# Run it from the root of the worktree: v2/bin/panel host v2/tools/reference/check-schema.sh
#
# The old migrations fill an empty database of the reference panel. The baseline is applied to another empty
# database of the same server, and the two are compared definition by definition. So are the session settings
# of the old panel's connection and of ours. The baseline as it would be written now is in v2/.out/database/.
# To take it over, after v2/bin/panel run --pull v2/.out/database -- true:
#   cp v2/.out/database/{schema.sql,data.sql,structure.txt} v2/packages/db/baseline/
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
web=panel-$PANEL_SLOT-ref-web db=panel-$PANEL_SLOT-ref-db
out=$PANEL_SRC/v2/.out/database
log=$(mktemp)
ref() { bash "$here/reference.sh" "$@" >>"$log" 2>&1 || { tail -5 "$log"; echo "RESULT schema pass=false score=0/1"; exit 1; }; }
trap 'bash "$here/reference.sh" down >/dev/null 2>&1; rm -f "$log"' EXIT

# the panel reads this file as another user, and a fresh checkout here lets only its owner read it
chmod a+r "$here/config.php"
ref up
# "up" adds the panel's settings, which are not the work of the migrations, so they start again from nothing
docker exec "$db" mariadb --skip-ssl -h127.0.0.1 -uroot -preference -e 'DROP DATABASE sspanel; CREATE DATABASE sspanel'
ref xcat Migration new
ref xcat Migration latest

mkdir -p "$out"
docker exec -i -u www-data "$web" php >"$out/old-session.tsv" <<'PHP'
<?php
require '/app/vendor/autoload.php';
require '/app/config/.config.php';
$db = new App\Services\DB();
$db->addConnection(App\Services\DB::getConfig());
foreach ($db->getConnection()->select('SHOW SESSION VARIABLES') as $row) {
    echo $row->Variable_name, "\t", $row->Value, "\n";
}
PHP

# the container of the checks, on the network address of the reference panel
docker run --rm --init --network "container:$web" --label panel.slot="$PANEL_SLOT" --memory 1g \
  -v "$PANEL_SRC:/work" -v /srv/panel/cache/pnpm:/pnpm -w /work -e PANEL_INSIDE=1 -e CI=1 \
  -e PANEL_DB_HOST=127.0.0.1 -e PANEL_DB_PORT=3306 -e PANEL_DB_USER=root -e PANEL_DB_PASSWORD=reference \
  -e PANEL_DB_NAME=sspanel -e PANEL_DB_PREFIX=baseline_ \
  "panel-node:$(sha1sum v2/tools/server/images/node.Dockerfile | cut -c1-12)" \
  v2/bin/panel db baseline v2/.out/database/old-session.tsv
