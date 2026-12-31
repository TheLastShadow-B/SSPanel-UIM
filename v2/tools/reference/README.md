# The reference panel

The old PHP panel at commit `9175298e`, unchanged, in an environment where every version is
pinned and the clock is ours. What it answers is what "right" means for the new panel.

```
v2/bin/panel reference up --clock 2026-03-01T09:30:00+08:00   # a new, empty panel at that moment
v2/bin/panel reference clock 2026-03-31T23:59:59+08:00        # move the clock of the running panel
v2/bin/panel reference clock 2026-03-31T23:59:59+08:00 --running
v2/bin/panel reference now                                    # what time PHP and the database see
v2/bin/panel reference xcat Tool createAdmin admin@example.com a-password
v2/bin/panel reference down
v2/bin/panel reference suite                                  # the old test suite against the baseline
v2/bin/panel reference versions
v2/bin/panel reference coverage                               # record what it answers: v2/docs/recordings.md
v2/bin/panel reference php v2/tools/legacy/answer.php         # a PHP script of this worktree, with the old code in /app
v2/bin/panel host v2/tools/reference/check-reference.sh       # is all of this exact and repeatable
```

On the test machine the panel answers on `127.0.0.1`, port 10 of the slot's block. Send
`Host: panel.example.com`; the node key is `reference-node-key`. From a container on the project's
network it is `http://panel-<slot>-ref-web/`.

## What runs

| container | contents |
|---|---|
| `panel-<slot>-ref-web` | nginx and PHP-FPM. The old code comes from `git archive` of the commit, its packages from the old `composer.lock`, without development packages, as `update.sh` installs them. `php xcat` runs here too. |
| `panel-<slot>-ref-db` | MariaDB |
| `panel-<slot>-ref-redis` | Redis. The old panel's key names are fixed, so it cannot live in the shared Redis. |

The three share one network address, so to the panel everything is on `127.0.0.1`. All data is in
memory: `up` always starts from nothing. The settings are the old panel's own
`.config.example.php` plus the few lines in `config.php`.

`image/Dockerfile` pins base images by digest, source packages by checksum and Debian packages by
snapshot date. `versions.json` holds the versions that decide the answers; recordings can quote it,
and `versions` fails when the images no longer match it.

## The clock

One file, `/clock/now`, holds the time for all containers of a panel, and
[libfaketime](https://github.com/wolfcw/libfaketime) makes PHP, nginx and MariaDB read it at every
look at the clock. A change therefore holds at once, also for processes and database connections
that are already open.

- **Why MariaDB has its own container and the same clock library.** `SET timestamp` for each new
  connection also moves `NOW()`, but it stops the clock inside the connection, does not cover
  `SYSDATE()` and does not reach connections that are open already. So it cannot give a clock that
  runs, and in the shared MariaDB it would change the time of the other slots.
- **Frozen means the second.** Within it, the microsecond moves on: in PHP after every 100 looks at
  the clock (`image/patience.c` says why), in MariaDB with every statement of a connection.
- **`up --clock`** lets the clock run while MariaDB starts, which it needs, and freezes it before
  the first row is written. Two starts at the same frozen moment give the same database, byte for byte.
- **Not covered:** timeouts and `sleep` take real time, and files get real dates. The files of the
  old code carry the date of the commit, which is what the version stamp of its stylesheet shows.
- **Redis keeps real time.** Everything with an expiry in Redis ends after so many real seconds,
  whatever the panel's clock says: rate limits, emailed codes, sign-in steps. With a frozen clock a
  limit of 120 requests a minute still opens again after 60 real seconds, and moving the clock an
  hour ahead does not open it. To start with fresh limits:
  `docker exec panel-<slot>-ref-redis redis-cli flushall`.

## Where it differs from a real server

- PHP is told that the request came over HTTPS, because nginx here stands for the server that ends
  TLS. The panel's cookies are marked `secure`, so a client that speaks plain HTTP to it has to
  send them back by hand.
- The visitor's address is `127.0.0.1`, or what the request says in `X-Reference-Client`. The panel
  does not see that header. Without this the address would be one of the container network.
- PHP does not sweep old sessions at random (`session.gc_probability = 0`, Debian's setting): with
  the clock ahead of the real time it would end sessions that were just opened.
- PHP-FPM has four workers from the start, so that nothing depends on load.
- pcov is installed and off. `-e PCOV_ENABLED=1` on the web container turns it on.

## The old test suite

`suite [<name>]` gives the suite its own MariaDB, Redis and clock, and no network. The clock starts
at 15 December 2026, noon, in the middle of a month, and runs. The settings are `config.test.php`.
The unit tests run in one process, every other file in its own. The reports (JUnit) and logs are in
`v2/.out/reference/suite-<name>/`; bring them back with
`v2/bin/panel run --pull v2/.out/reference -- true`.

`suite-baseline.json` has every test with its result: `passed`, `failed`, `skipped`, or `no result`
for a test that is in the suite's own list but did not report. To accept a new baseline, copy
`results.json` of a run over it and explain the difference in the commit.
