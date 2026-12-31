#!/bin/bash
# The web side of the panel in one container: PHP writes uploads and nginx serves them,
# so both have to see the same files. If either ends, the container ends.
php-fpm &
nginx -g 'daemon off;' &
wait -n
