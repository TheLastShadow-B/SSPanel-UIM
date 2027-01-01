#!/usr/bin/env bash
# The servers that `panel check connections` connects to: two MariaDB, two Redis, and the folders with their sockets.
# They belong to one run, have no port outside of the network, and are ready when they answer: the check waits for that.
# Called by slotctl on the test machine and by the workflow on GitHub.
#
#   connections.sh up <name> <network> [<label>]   start them; PANEL_CONNECTIONS_PASSWORD is the password of all
#   connections.sh options <name>                  what `docker run` of the check needs to reach them
#   connections.sh down <name>                     remove them and everything they wrote
set -euo pipefail

mariadb_image=mariadb:11.8.10@sha256:2b25eed044d8a905fc485627cd479a424b44561ae5f5a39b63cc3e89edbb20d8
redis_image=redis:7-alpine@sha256:7f7d30b7fdd09467bac58198a1f166dd69789d348d4fe859cccb20e0cf287fbe

command=$1 name=$2
shift 2

down() {
  docker rm -fv "$name-writer" "$name-reader" "$name-redis" "$name-redis-locked" >/dev/null 2>&1 || true
  docker volume rm -f "$name-database-socket" "$name-redis-files" >/dev/null 2>&1 || true
}

up() {
  local network=$1 label=(--label "${2:-panel.connections=1}") one
  down
  for one in "$name-database-socket" "$name-redis-files"; do docker volume create "${label[@]}" "$one" >/dev/null; done
  start() { # start <name> <memory> <docker run arguments>
    local container=$1 memory=$2; shift 2
    docker run -d --quiet --name "$container" --network "$network" --memory "$memory" --memory-swap "$memory" --pids-limit 256 \
      "${label[@]}" "$@" >/dev/null
  }
  local database=("$mariadb_image" --innodb-buffer-pool-size=32M --innodb-log-file-size=8M --innodb-flush-log-at-trx-commit=0
    --skip-log-bin --max-connections=60 --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci)
  local redis=(redis-server --save '' --appendonly no --maxmemory 16mb)
  start "$name-writer" 512m -e MARIADB_ROOT_PASSWORD="$PANEL_CONNECTIONS_PASSWORD" \
    -v "$name-database-socket:/run/mysqld" "${database[@]}"
  start "$name-reader" 512m -e MARIADB_ROOT_PASSWORD="$PANEL_CONNECTIONS_PASSWORD" "${database[@]}"
  # one that lets everybody in, and one that asks for a password; the check gives the second one its users and its TLS
  start "$name-redis" 64m -v "$name-redis-files:/data" "$redis_image" "${redis[@]}" --protected-mode no \
    --unixsocket /data/redis.sock --unixsocketperm 777
  start "$name-redis-locked" 64m -v "$name-redis-files:/data" "$redis_image" "${redis[@]}" \
    --requirepass "$PANEL_CONNECTIONS_PASSWORD"
}

case $command in
  up) up "$@" ;;
  down) down ;;
  options)
    echo "--env PANEL_CONNECTIONS=$name --env PANEL_CONNECTIONS_PASSWORD" \
      "--volume $name-database-socket:/connections/database --volume $name-redis-files:/connections/redis" ;;
  *) echo "connections.sh: unknown command: $command" >&2; exit 2 ;;
esac
