#!/usr/bin/env bash
# XrayR, the program on the nodes, against the old panel and the new one at the same time; v2/docs/node-program.md.
# Runs on the test machine, outside a container: v2/bin/panel host v2/tools/node-program/run.sh
#
#   --break wrong-key | renamed-field | new-etag | traffic-500
#       puts this fault between the nodes and the new panel, to see that the run notices. Never changes a panel.
set -euo pipefail
umask 022

here=$(cd "$(dirname "$0")" && pwd)
state=$(dirname "$PANEL_SRC")/node-program
run=$state/run
out=$PANEL_SRC/v2/.out/node-program # `panel run` and `panel host` bring it back
prefix=panel-$PANEL_SLOT-node-program
old_set=node-program # the reference panel gets this name, beside one that somebody started by hand
xray_image=ghcr.io/xtls/xray-core@sha256:71e6e870069197b572761ebcb3c528778c1b9cde7c72e6cdc9afea9e9ab0abd5 # v26.12.31
clash_image=metacubex/mihomo@sha256:56cc59a16cd78486be9d02b48a3d43ce2581c49e3392f16022ce8b79a6599cfd # v1.19.36
mariadb_image=mariadb:11.8.10@sha256:2b25eed044d8a905fc485627cd479a424b44561ae5f5a39b63cc3e89edbb20d8
redis_image=redis:7-alpine@sha256:7f7d30b7fdd09467bac58198a1f166dd69789d348d4fe859cccb20e0cf287fbe

die() { echo "node-program: $*" >&2; exit 2; }

fault=''
case "${1:-}" in
  '') ;;
  --break) fault=${2:-}
    case $fault in wrong-key | renamed-field | new-etag | traffic-500) ;; *) die "no such fault: ${fault:-none was named}" ;; esac ;;
  *) die "unknown option: $1" ;;
esac

mkdir -p "$state"
exec 9>"$state/lock"
flock -n 9 || die 'a run is already going on in this slot'

# ${side:?} holds which half a function is for: each half runs in a shell of its own
side=''
name() { echo "$prefix-${side:?}-$1"; }
start() { # start <name> <memory> <docker run arguments>
  local own=$1 memory=$2; shift 2
  docker run -d --init --name "$(name "$own")" --label panel.slot="$PANEL_SLOT" --label panel.node-program=1 \
    --network "$(name net)" --memory "$memory" --memory-swap "$memory" "$@" >/dev/null
}
reference() {
  REFERENCE_SET=$old_set PANEL_NETWORK=$prefix-old-net REFERENCE_MOUNTS="-v $here/panel.sh:/opt/reference/start.sh:ro -v $run/old:/shared" \
    bash "$here/../reference/reference.sh" "$@"
}
remove() {
  local ids
  ids=$(docker ps -aq --filter label=panel.slot="$PANEL_SLOT" --filter label=panel.node-program=1)
  # shellcheck disable=SC2086
  [ -z "$ids" ] || docker rm -fv $ids >/dev/null
  reference down >/dev/null 2>&1 || true
  docker network rm "$prefix-old-net" "$prefix-new-net" >/dev/null 2>&1 || true
}
trap remove EXIT
trap 'exit 130' INT TERM
remove

program=$(bash "$here/build.sh")
node_image=$(bash "$here/../server/slotctl" image "$PANEL_SLOT")
pids=()
for image in "$xray_image" "$clash_image" "$mariadb_image" "$redis_image"; do
  docker image inspect "$image" >/dev/null 2>&1 || { docker pull -q "$image" >/dev/null & pids+=($!); }
done
for pid in "${pids[@]}"; do wait "$pid" || die 'an image could not be pulled'; done

began=$SECONDS
rm -rf "$run" "$out"
mkdir -p "$out"
# the packages of this worktree; it does nothing when they are there
docker run --rm --init --name "$prefix-packages" --label panel.slot="$PANEL_SLOT" --label panel.node-program=1 --memory 3g --memory-swap 3g \
  -e CI=1 -v "$PANEL_SRC:/work" -v /srv/panel/cache/pnpm:/pnpm -w /work "$node_image" \
  node -e "import('./v2/packages/cli/src/lib/install.ts').then(async ({ install }) => process.exit((await install()) ? 0 : 1))" ||
  die 'the packages could not be installed'

certificates() { # an authority that only the client programs of this run trust, and one certificate of it
  local folder=$run/certificates
  mkdir -p "$folder"
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 2 -subj '/CN=made up for a test' \
    -addext 'basicConstraints=critical,CA:TRUE' -keyout "$folder/ca.key" -out "$folder/ca.pem" 2>/dev/null
  openssl req -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -subj '/CN=www.example.com' -keyout "$folder/key.pem" -out "$folder/request.pem" 2>/dev/null
  openssl x509 -req -in "$folder/request.pem" -CA "$folder/ca.pem" -CAkey "$folder/ca.key" -CAcreateserial -days 2 \
    -extfile <(echo 'subjectAltName=DNS:www.example.com,DNS:reality.example.com') -out "$folder/certificate.pem" 2>/dev/null
  chmod a+r "$folder"/*
}

# These addresses are fixed, because a node has to call from the one that the panel knows. So only one run at a time
# can have them on this machine: a second one, from another slot, waits here.
network() { # network <IPv4 part> <IPv6 part>
  local said tries
  for ((tries = 0; tries < 300; tries++)); do
    said=$(docker network create --internal --ipv6 --subnet "$1" --subnet "$2" --label panel.slot="$PANEL_SLOT" "$(name net)" 2>&1) && return
    case $said in *overlap*) ;; *) die "no network: $said" ;; esac
    [ $tries -gt 0 ] || echo 'another slot has the network of this test; waiting for it' >&2
    sleep 2
  done
  die 'another slot kept the network of this test for ten minutes'
}

wait_for_file() { # wait_for_file <file> <seconds>: ends as well when the lab does
  local tries
  for ((tries = 0; tries < $2 * 5; tries++)); do
    [ ! -e "$1" ] || return 0
    [ "$(docker inspect -f '{{.State.Running}}' "$(name lab)" 2>/dev/null)" = true ] || return 1
    sleep 0.2
  done
  return 1
}

half() { # half <old|new> <first IPv4 address> <IPv6 network>
  side=$1
  local base=$2 v6=$3 shared=$run/$1 four=${2%.*} last=${2##*.} key=made-up-node-key db_host db_user db_name db_password=made-up panel_host id
  mkdir -p "$shared/panel" "$shared/nodes" "$shared/clash" "$shared/second"
  cp "$run/certificates/"{ca,certificate,key}.pem "$shared/"
  at() { echo "$four.$((last + $1))"; }
  network "$base/25" "$v6::/48"

  if [ "$side" = old ]; then
    reference up >"$out/old-start.txt" 2>&1 || { tail -5 "$out/old-start.txt" >&2; return 1; }
    panel_host=panel-$PANEL_SLOT-$old_set-web:80
    db_host=${panel_host%:*} db_user=sspanel db_name=sspanel db_password=reference key=reference-node-key
    # all nodes have one address here and ask every few seconds, which is more than the usual limits let through
    echo '{"rate_limit_webapi_ip":100000,"rate_limit_webapi":100000,"rate_limit_sub_ip":100000}' >"$(dirname "$PANEL_SRC")/reference/$old_set/clock/config.json"
  else
    panel_host=$(name panel):3000
    db_host=$(name db) db_user=panel db_name=panel
    start db 512m --tmpfs /var/lib/mysql -e MARIADB_INITDB_SKIP_TZINFO=1 -e MARIADB_RANDOM_ROOT_PASSWORD=1 -e TZ=Asia/Shanghai \
      -e MARIADB_DATABASE="$db_name" -e MARIADB_USER="$db_user" -e MARIADB_PASSWORD="$db_password" "$mariadb_image" \
      --collation-server=utf8mb4_unicode_ci --skip-log-bin --innodb-log-file-size=32M
    start redis 64m --tmpfs /data "$redis_image" redis-server --save '' --appendonly no
    start panel 384m -v "$PANEL_SRC:/work:ro" -v "$shared:/shared" -v "$here/panel.sh:/panel.sh:ro" -w /work \
      -e PANEL_ENV=production -e PANEL_HTTP_HOST=0.0.0.0 -e PANEL_HTTP_PORT=3000 -e PANEL_BASE_URL=https://panel.example.com \
      -e PANEL_KEY=made-up-panel-key -e PANEL_NODE_KEY="$key" -e PANEL_TRUSTED_PROXIES="$(at 10)" \
      -e PANEL_DB_HOST="$db_host" -e PANEL_DB_NAME="$db_name" -e PANEL_DB_USER="$db_user" -e PANEL_DB_PASSWORD="$db_password" \
      -e PANEL_REDIS_HOST="$(name redis)" "$node_image" bash /panel.sh
  fi

  start lab 256m --ip "$(at 10)" --ip6 "$v6::10" -v "$PANEL_SRC:/work:ro" -v "$shared:/shared" -w /work -e NODE_OPTIONS=--max-old-space-size=176 \
    -e NODE_PROGRAM_SIDE="$side" -e NODE_PROGRAM_DIR=/shared -e NODE_PROGRAM_PANEL="$panel_host" -e NODE_PROGRAM_KEY="$key" \
    -e NODE_PROGRAM_DB_HOST="$db_host" -e NODE_PROGRAM_DB_USER="$db_user" -e NODE_PROGRAM_DB_PASSWORD="$db_password" -e NODE_PROGRAM_DB_NAME="$db_name" \
    -e NODE_PROGRAM_LAB_V4="$(at 10)" -e NODE_PROGRAM_NODE_V4="$(at 20)" -e NODE_PROGRAM_NODE_V6="$v6::20" \
    -e NODE_PROGRAM_CLIENT_V4="$(at 30)" -e NODE_PROGRAM_CLIENT_V6="$v6:a::1" -e NODE_PROGRAM_SECOND_V6="$v6:b::1" -e NODE_PROGRAM_XRAY_V4="$(at 32)" \
    ${fault:+$([ "$side" = old ] || echo "-e NODE_PROGRAM_FAULT=$fault")} \
    "$node_image" node v2/tools/node-program/src/main.ts

  if wait_for_file "$shared/settings-ready" 90; then
    local names=()
    for id in $(seq 1 40); do names+=(--network-alias "node-$id.example.com"); done
    start nodes 256m --ip "$(at 20)" --ip6 "$v6::20" "${names[@]}" -v "$shared:/shared" -v "$program:/program/XrayR:ro" -v "$here/nodes.sh:/nodes.sh:ro" \
      --add-host "panel.example.com:$(at 10)" --add-host "reality.example.com:$(at 10)" \
      --add-host "target.example.com:$v6::10" --add-host "forbidden.example.com:$v6::10" "$node_image" bash /nodes.sh & 
    start clash 192m --ip "$(at 30)" --ip6 "$v6:a::1" -v "$shared:/shared" -e SSL_CERT_FILE=/shared/ca.pem "$clash_image" -d /shared/clash &
    start second 96m --ip "$(at 31)" --ip6 "$v6:b::1" -v "$shared:/shared" -e SSL_CERT_FILE=/shared/ca.pem "$clash_image" -d /shared/second &
    start xray 96m --ip "$(at 32)" --ip6 "$v6:c::1" -v "$shared:/shared:ro" "$xray_image" run -c /shared/xray/config.json &
    wait
  fi
  timeout 400 docker wait "$(name lab)" >/dev/null || echo "the $side half took too long" >&2

  mkdir -p "$out/$side"
  for id in lab clash second xray panel; do docker logs "$(name "$id")" >"$out/$side/$id.txt" 2>&1 || true; done
  [ "$side" = new ] || docker logs "${panel_host%:*}" >"$out/$side/panel.txt" 2>&1 || true
  docker ps -aq --filter label=panel.slot="$PANEL_SLOT" --filter name="$prefix-$side" |
    xargs -r docker inspect -f '{{.Name}} out of memory: {{.State.OOMKilled}}' | { grep 'true$' >&2 || true; }
  cp -r "$shared/nodes/." "$out/$side/nodes" 2>/dev/null || true
  cp -r "$shared/tries" "$out/$side/tries" 2>/dev/null || true
  cp "$shared/results.json" "$out/$side/results.json" 2>/dev/null || echo "the $side half has no results; see v2/.out/node-program/$side/lab.txt" >&2
}

certificates
half old 192.0.2.0 3fff:0:1 & old=$!
half new 192.0.2.128 3fff:0:2 & new=$!
wait $old || echo 'the half with the old panel did not come to its end' >&2
wait $new || echo 'the half with the new panel did not come to its end' >&2
docker run --rm --init --name "$prefix-compare" --label panel.slot="$PANEL_SLOT" --label panel.node-program=1 --network none --memory 256m --memory-swap 256m \
  -v "$PANEL_SRC:/work:ro" -w /work "$node_image" node v2/tools/node-program/src/compare.ts v2/.out/node-program "$((SECONDS - began))" "$fault"
