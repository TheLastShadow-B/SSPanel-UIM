# The images of the reference panel. Every download is pinned: base images by digest,
# source packages by checksum, Debian packages by the snapshot the PHP image was built from.
# Built by reference.sh, which adds panel.tar: the old panel at its commit.
# Targets: panel (nginx and PHP-FPM), suite (the old test suite), database.

FROM composer:2.11.4@sha256:e9b7acaf51666397cca0df2e570b7e1bf01a3bb8154737244025b6e215baaa0e AS composer

FROM php:8.4.29-fpm-bookworm@sha256:8f2f9ada86be4a7b638132043aad265b384ff175a2204e17fd292850ce12a16a AS base
RUN sed -i '/^URIs:/d; s/^# http/URIs: http/' /etc/apt/sources.list.d/debian.sources \
 && printf 'Acquire::Check-Valid-Until "false";\nAcquire::Retries "5";\n' >/etc/apt/apt.conf.d/90snapshot

# The clock: libfaketime for everything, and patience.so for PHP (see patience.c).
# Built on the oldest C library of the three images, so that it loads in all of them.
FROM base AS clock
ADD --checksum=sha256:d6468957b11bae8e541524ad43f2cdf91e5d87c8996183897c0499856024c90c \
  https://github.com/wolfcw/libfaketime/archive/refs/tags/v0.9.14.tar.gz /src/libfaketime.tar.gz
COPY patience.c /src/
RUN mkdir -p /src/libfaketime /clocklib && tar -xzf /src/libfaketime.tar.gz -C /src/libfaketime --strip-components=1 \
 && FAKETIME_COMPILE_CFLAGS=-DPTHREAD_SINGLETHREADED_TIME make -C /src/libfaketime/src libfaketime.so.1 \
 && cp /src/libfaketime/src/libfaketime.so.1 /clocklib/libfaketime.so \
 && gcc -O2 -Wall -Wextra -Werror -shared -fPIC -o /clocklib/patience.so /src/patience.c -ldl

FROM base AS runtime
ADD --checksum=sha256:d57629a0f312a0b5e6ff7c8b68c57774c743904682ee0e7ac13a2f050cd1a97a https://pecl.php.net/get/redis-6.4.0.tgz /tmp/pecl/redis.tgz
ADD --checksum=sha256:bc8404807a3a4dc896b310af21a7f8063aa238424ff77f27eb6ffa88b5874b8a https://pecl.php.net/get/yaml-2.3.0.tgz /tmp/pecl/yaml.tgz
ADD --checksum=sha256:23255c8c9335a9636ccb743f5302436a97a582a0bbde9869485be911bbc15da8 https://pecl.php.net/get/pcov-1.0.12.tgz /tmp/pecl/pcov.tgz
# the extensions the old panel's CI installs and its locked packages need, as far as the PHP image does not have them
RUN apt-get update && apt-get install -y --no-install-recommends nginx libgmp-dev libyaml-dev libzip-dev \
 && docker-php-source extract \
 && for e in redis yaml pcov; do mkdir /usr/src/php/ext/$e && tar -xzf /tmp/pecl/$e.tgz -C /usr/src/php/ext/$e --strip-components=1; done \
 && docker-php-ext-install -j8 bcmath gmp mysqli pdo_mysql zip redis yaml pcov \
 && docker-php-source delete && rm -rf /tmp/pecl /var/lib/apt/lists/* \
 && cp "$PHP_INI_DIR/php.ini-production" "$PHP_INI_DIR/php.ini"
ADD --chown=www-data:www-data panel.tar /app/
WORKDIR /app

FROM runtime AS packages
RUN apt-get update && apt-get install -y --no-install-recommends git unzip
COPY --from=composer /usr/bin/composer /usr/local/bin/composer
USER www-data
ENV COMPOSER_HOME=/tmp/composer
FROM packages AS packages-panel
# the command of the old panel's update.sh
RUN composer install --no-dev --no-interaction --no-progress
FROM packages AS packages-suite
# the command of the old panel's CI
RUN composer install --prefer-dist --no-interaction --no-progress --optimize-autoloader

# The settings come after the packages, so that a change to them is built in seconds.
FROM runtime AS configured
COPY php.ini $PHP_INI_DIR/conf.d/zz-reference.ini
COPY php-fpm.conf /usr/local/etc/php-fpm.d/zz-reference.conf
COPY nginx.conf /etc/nginx/nginx.conf
COPY start.sh now.php versions.php /opt/reference/
COPY --from=clock /clocklib /opt/clock
ENV LD_PRELOAD="/opt/clock/patience.so /opt/clock/libfaketime.so" FAKETIME_TIMESTAMP_FILE=/clock/now FAKETIME_FMT=%s \
    FAKETIME_NO_CACHE=1 FAKETIME_DONT_FAKE_MONOTONIC=1 FAKETIME_DISABLE_SHM=1 NO_FAKE_STAT=1 PCOV_ENABLED=0

FROM configured AS panel
COPY --from=packages-panel /app/vendor /app/vendor
CMD ["bash", "/opt/reference/start.sh"]

FROM configured AS suite
COPY --from=packages-suite /app/vendor /app/vendor
USER www-data

FROM mariadb:11.8.10@sha256:2b25eed044d8a905fc485627cd479a424b44561ae5f5a39b63cc3e89edbb20d8 AS database
COPY --from=clock /clocklib/libfaketime.so /opt/clock/libfaketime.so
ENV LD_PRELOAD=/opt/clock/libfaketime.so FAKETIME_TIMESTAMP_FILE=/clock/now FAKETIME_FMT=%s \
    FAKETIME_NO_CACHE=1 FAKETIME_DONT_FAKE_MONOTONIC=1 FAKETIME_DISABLE_SHM=1 NO_FAKE_STAT=1
