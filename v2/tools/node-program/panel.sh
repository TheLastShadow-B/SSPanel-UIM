#!/bin/bash
# Runs a panel in its container, the old one or the new one, and stops it for as long as the file /shared/panel/stop is
# there, as an operator does for an update: nobody listens then, and the container with its address stays.
set -u

stop=/shared/panel/stop
if command -v php-fpm >/dev/null; then
  begin() { php-fpm & first=$!; nginx -g 'daemon off;' & second=$!; }
  end() { nginx -s quit; wait $second; kill -QUIT $first; wait $first; }
else
  until [ -e /shared/database-ready ]; do sleep 0.1; done
  begin() { node v2/apps/api/src/main.ts & first=$! second=$!; }
  end() { kill -TERM $first; wait $first; }
fi
while true; do
  begin
  until [ -e $stop ]; do kill -0 $first && kill -0 $second || exit 1; sleep 0.1; done
  end
  touch /shared/panel/stopped
  while [ -e $stop ]; do sleep 0.1; done
  rm -f /shared/panel/stopped
done
