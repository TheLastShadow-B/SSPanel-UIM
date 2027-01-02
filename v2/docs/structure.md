# How v2 is put together

`v2/` is one pnpm workspace: several packages with one lock file, one set of compiler settings and one version of every dependency. Node runs the TypeScript files as they are, so there is no build step on the server side.

## Folders

| Folder | What belongs there | State |
| --- | --- | --- |
| `packages/core` | business rules: no HTTP, no SQL, no system time | started: the clock, exact money, what counts as a customer's device, the keys for Shadowsocks 2022, how the rate of a node changes in a day, what the probes of the nodes mean, the state of a node, the country in its name, and where a fault of a node is |
| `packages/cli` | the `panel` command and the checks | started |
| `packages/db` | table types, queries, migrations | started: the baseline, connections, migrations, test databases; see `database.md` |
| `packages/program` | what every program needs that runs on the server: the keys of the configuration, the log, the start and the stop, and what more than one of them reads from the database | started: used by `apps/api` and `apps/worker` |
| `packages/contract` | schemas shared by the server and the web apps, and the published description of the API (`openapi.json`) | started: modules, failures, health, the session, the operator's nodes, their faults |
| `packages/legacy` | JSON, ETags, YAML and times whose text is the same as the old panel's, byte for byte | complete; see `legacy.md` |
| `apps/api` | the HTTP server: the API, `/mod_mu`, `/sub`, incoming messages from other services | started: the foundation, the health answer, the sign-in, the operator's nodes and their faults (reading); see `api.md` and `sign-in.md` |
| `apps/worker` | scheduled jobs and queues | started: it finds the faults of nodes and tells the operator; see `health.md` |
| `apps/web` | the customers' app and the operator's app | started: the frame, the components, sample pages, signing in and out; see `web.md` |
| `recordings/` | recorded answers of the old panel, which the new one is compared with | `/mod_mu`, `/sub` and one job; see `recordings.md` |
| `tools/` | what runs beside the panel: the test machine's scripts, the reference panel and its recorder (`reference`), the generator of made-up data (`dataset`), the replay of the recordings against the new panel (`replay`), the comparison with PHP (`legacy`), the local copy (`copy`) and the stand-in node (`node`), see `local-copy.md`, the test with the real program of the nodes (`node-program`), see `node-program.md`, and the search for faults that no check would notice (`mutation`), see `mutation.md`. A tool written in TypeScript is a package like the others; only `legacy` is not, because it reaches into the tests of `packages/legacy` | started |
| `docs/` | this file, `api.md`, `configuration.md`, `database.md`, `differences.md`, `health.md`, `legacy.md`, `local-copy.md`, `mutation.md`, `node-program.md`, `recordings.md`, `sign-in.md`, `web.md`, and the ledger | started |

A package is created by the task that has something to put in it, never ahead of time.

`apps` may import from `packages`; `packages` never import from `apps`, and `core` imports from no other package. `apps/api` takes one thing from `apps/web`: the function in `server/static.ts` that serves the built apps. `tools` may import from both, and only the `panel` command imports from `tools`. The flows of `apps/web` start `apps/api` as a program of its own and import nothing from it; the two addresses that they need in addition are in `tools/copy/flows/example-route.ts`, which the check hands to that program.

## Adding a package

1. Create `packages/<name>/package.json` (or `apps/<name>/package.json`), like the one of `core`: name `@panel/<name>`, `"private": true`, `"license": "MIT"`, `"type": "module"`, and `"exports": "./src/index.ts"` if others import it.
2. Put the code in `src/`, one folder per feature, with each test next to what it tests (`money.ts`, `money.test.ts`).
3. Another package that uses it lists `"@panel/<name>": "workspace:*"` in its dependencies.
4. Renew the lock file (below).

The compiler settings in `v2/tsconfig.json` cover every package by themselves. Only `apps/web` is left out, because code for a browser needs other settings: its own `tsconfig.json` extends `../../tsconfig.json`. `docs/web.md` says how that package is put together. The `types` check fails for a file that no settings cover.

Imports name the file with its ending: `import { Money } from './money.ts'`. Only syntax that can be erased is allowed, so no `enum`, no `namespace` and no parameter properties.

## Packages

Versions are exact and stand in one place, the `catalog` in `pnpm-workspace.yaml`; a `package.json` says `"catalog:"`. TypeScript stays below 6.1, because typescript-eslint requires that.

After a change to `pnpm-workspace.yaml` or any `package.json`, renew the lock file on the test machine and commit it:

```sh
v2/bin/panel run --pull v2/pnpm-lock.yaml -- bash -c 'cd v2 && pnpm install --lockfile-only'
```

`panel check` installs what the lock file says, and only when something changed since the last time. It refuses a lock file that does not match the `package.json` files. pnpm does not install a version published less than a day ago.

## Checks

`panel check` runs every check it finds. A check is one folder, `packages/cli/src/checks/<name>/`, whose `check.ts` has the check as its default export; there is no list to edit. It has a name, a goal in one sentence, the names of the checks that must pass before it, and a function that returns how much passed, how much there was, and what is different. A difference is one line, or a `Problem` of several lines that is printed whole or not at all. `packages/cli/src/runner/check.ts` describes it exactly, and `checks/old-tree` is a short example.

- Checks run at the same time unless one needs another.
- On GitHub two machines do a half each: `panel check --web` is every check whose name begins with `web-`, and `panel check --no-web` is the rest. A new check is in one of them by its name. On a machine with few cores the checks of the pages run one after the other.
- A check that could not do its work returns `{ notRun: '<reason>' }`. That, an exception, and a check that found nothing to look at are shown as NOT RUN, and the whole result is then not a pass.
- Put the most useful difference first: only the first few are printed. Everything goes to `v2/.out/<name>.txt`.
- Never print a secret: the output of the workflow on GitHub is public.
- A check that accepts arguments, such as one group of recordings, says so in `usage`.

What the present ones make sure of is printed by `panel check --list`. Some things about them:

- **lint**: comments that switch a rule off have no effect. An exception is made in `eslint.config.ts`, with its reason.
- **clock** looks at `packages/core`, `apps/api` and `apps/worker`. Only `core/src/clock/system-clock.ts` may read the system's time.
- **web-a11y**, **web-design** and **web-flows** open what **web-build** built in Chromium, which is part of the container's image. The version in `tools/server/images/node.Dockerfile` and that of `playwright` in the catalog change together.
- **web-flows** does what people do, in front of the real server. It makes up to six databases of its own on the server for tests, and starts a server for each. The files `apps/web/flows/*.flow.ts` are the flows; `web.md` says how to add one. With a part of a name it does only those.
- **money** goes by names. A value whose name ends in a word such as price, amount, balance, fee or refund must not have the type `number`. It cannot recognise money under another name.
- **openapi** compares `packages/contract/openapi.json` with what the routes say. When it fails, the new one is in `v2/.out/openapi.json`.
- **api** runs the tests of the features and counts the answers they got: every status that a route describes, at least once.
- **database** makes databases of its own on the server for tests. When the table types differ, the new ones are in `v2/.out/database/tables.ts`.
- **recordings** without arguments checks the recorded files and replays the groups of `tools/replay/src/must-pass.ts` against the new panel. With the name of a group, or the beginning of a name, it replays those, on the list or not. `recordings.md` describes the replay.
- **legacy** compares with what PHP printed once. The comparison with PHP itself is `v2/bin/panel host v2/tools/legacy/compare.sh`; run it after every change to `packages/legacy`.
- **sign-in** signs in with the passwords of `checks/sign-in/hashes.txt`, for which PHP said whether they are right, and runs the tests of the sign-in, each of which is one case. `cases.txt` names those that must be there, so a case that is lost is noticed; add a line for a new one.
- **health** runs the tests of the faults of nodes, each of which is one case: the rules, the worker with a real database, a stand-in for Telegram and a clock that is moved, and the address that the page reads. `cases.txt` names those that must be there. It prints the longest time from the death of a node to the message, the one from the first failure, and the longest round of the worker, and each has a limit (`judge.ts`). That round is measured by the clock of the machine, in `apps/worker/src/health/load.test.ts`. **unit** leaves this file out, because it turned red there when the machine was busy. When it does not run here either, or measures nothing, this check fails.
- **connections** goes from the environment to real servers: two MariaDB and two Redis of its own, which `tools/server/connections.sh` starts before the run and removes after it. Its cases are `*.case.ts` in `apps/api/src/config/connections`, which **unit** does not see; `cases.txt` names those that must be there. With a part of a name it runs the cases that have it in theirs: `panel check connections TLS`.
- **nodes-api** fills three databases, asks the panel about the nodes as the page would, in a program of its own (`apps/api/dev/ask-nodes.ts`), and compares every number and word with what it works out by itself from the rows (`expected.ts`). Nothing in there may come from the feature. Two of the databases are made-up data with the cases of `own-rows.ts`, one for a panel in Shanghai and one in a zone with half hours that changes its clocks in those days; the third holds what PHP was asked once: in which country more than 2,000 names are, and what days of measurements look like. `ask-php.php` says how its answers are made anew, which is needed after a change to `names.ts`, `histories.ts` or the nodes of the made-up data. Then it asks as everybody who may not, also with HEAD, and looks for secrets in every answer and in the log. Which settings of a node may be shown stands in `harmless.ts`, by who reads them: when the feature is to show another one, work out anew whether it is harmless, and do not copy the line.

The tests of `apps/api` need a Redis, and those of `packages/db` and `apps/api` a MariaDB on which they can make databases. In a slot, the addresses are in the environment (`PANEL_REDIS_*`, `PANEL_DB_*`).

## The ledger

`docs/ledger/` lists everything the old panel does that someone or something outside its code can notice. The new panel replaces the old one when every row is closed. There is one file for each kind of row and one line for each row, with these columns, separated by tabs:

| Column | What it says |
| --- | --- |
| `kind` | the name of the file |
| `key` | the name of the thing; the rows are sorted by it, capital letters first |
| `what` | what it is for, in plain English; more details stand in square brackets |
| `old_code` | where it is in the old panel |
| `area` | the milestone that builds it: M1 node and subscription interfaces, M2 sign-in and node list, M4 nodes, M5 accounts, M6 customer home, M7 money, M8 tickets, M9 operator pages, M10 background work |
| `decision` | `rebuild`, `rebuild changed`, `drop` (only when the operator agreed) or `not applicable` (it was not in use) |
| `new_code` | the files in `v2/` that do it now, separated by a comma and a space |
| `check` | the checks that prove it, written the same way; a name may be followed by the part it looks at |
| `status` | `open` or `closed` |

To close a row, fill in `new_code` and `check` and write `closed`. A row that is dropped or not applicable has no `new_code`, but it still needs a check.

`panel check ledger` reads the old code by itself and names every route, setting, configuration key, template, command, sub-command and job that has no row, and every row that leads nowhere. The kinds `address`, `effect`, `external`, `bot`, `mail` and `notice` were found by reading. For those it checks the form and that the old line exists, but it cannot tell that a row is missing: add one whenever you find something.

## Commands and the scoreboard

A command is one line in `packages/cli/src/main.ts` and one file in `packages/cli/src/commands/`. The program starts before anything is installed, so `main.ts` and what it imports directly use only Node's own modules.

`panel db` looks after a database: `db status`, `db migrate` and more; `database.md` describes them.

`panel up`, `down`, `clock` and `now` are for the local copy. The runner starts `tools/copy/copy.sh` for them, because containers cannot be started from inside one; `commands/up.ts` is the part of `up` that runs in a container.

`panel status` shows the rows of `packages/cli/src/scoreboard/rows.ts`. A row without a source says "not built yet"; the task that builds the source adds the line that reads it.

## Licence

The new panel is derived from the old one. The MIT licence and the copyright notice in `LICENSE`, at the root of the repository, apply to everything in `v2/` too, and stay in place.
