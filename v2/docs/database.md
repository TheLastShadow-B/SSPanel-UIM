# The database

The new panel works on the database of the old one, and the old panel must be able to go on with it afterwards. So changes to the structure only add, until long after the switch.

`v2/packages/db` holds everything about it:

| Part | What it is |
| --- | --- |
| `baseline/` | The database that the old migrations build, at the version in `src/baseline/baseline.ts`: `schema.sql` (tables), `data.sql` (rows they insert) and `structure.txt` (the same structure, one line for each definition). A script writes these files |
| `migrations/` | What the new panel adds |
| `src/schema/tables.ts` | The types of all tables, written by `panel db types` |
| `src/index.ts` | What features use |

## Queries

```ts
const database = openDatabase(config.database); // once, for the whole program
const db = database.unit(); // once for each request or job; a handler of the API finds it as `db` in its call
await db.selectFrom('user').select(['id', 'money']).where('email', '=', email).executeTakeFirst();
```

- **Values.** Decimals, 64-bit integers and dates arrive as text, exactly as MariaDB prints them; smaller integers are numbers. `COUNT` and `SUM` give text too. A `Date` cannot be sent.
- **Arithmetic.** A text in a calculation makes MariaDB calculate with floating-point numbers: `` sql`money + ${'0.10'}` `` is wrong. Say what it is: `` sql`money + CAST(${'0.10'} AS DECIMAL(12,2))` ``. A `bigint` is exact as it is. Comparing a column with a text is exact.
- **Dates.** `DATETIME` columns hold local time in the zone of `PANEL_TIME_ZONE`. Nothing converts them.
- **Changes** report how many rows were changed. Rows that already had the value do not count.
- **Transactions.** Use `transaction(db, work)`. It runs at READ COMMITTED: lock the row with `.forUpdate()`, then read, then decide. `{ retryDeadlocks: 2 }` starts the work again after a deadlock; allow it only when the work does nothing outside the database.
- **The binary log** of the server, if it writes one, has to have the format ROW or MIXED (`binlog_format`). With STATEMENT the server refuses every change in a transaction at READ COMMITTED.
- **Separate servers for reading.** A unit reads from one of them until its first write, then from the server it wrote to. Raw SQL, locks and transactions go to that server as well, and count as a write. `database.unit({ newest: true })` reads from that server from the start: for what must count at once, such as a ban.
- **The second line.** A unit takes a connection for each question or transaction. There are ten to each server, and whoever finds none waits. What must not hold up anybody else runs in `inSecondLine(work)` (`src/connection/second-line.ts`): all of it together has at most five of the ten, and what is over that waits in a line of its own until one of the five comes back. It goes by who began the work, so it holds for everything that the work calls, also after a wait. The server of the panel puts all requests under `/api/v1` there, except for the health address. Those who are not in it can use all ten, and the database never sees more than ten from one program: it is one pool with a gate, because a pool for each side would either open more connections or leave half of them idle.
- **Failures** are a `DatabaseError` with a `code` such as `ER_DUP_ENTRY` and, where the server names one, the key or column in `about`. They hold no values and no SQL. The stack shows which query it was. `isAway` says that the server could not be reached, or gave no answer; the API then answers 503.

## Limits

Nothing that a feature asks of the database waits without end, whatever happens to a connection:

| What takes too long | Limit | What happens then |
| --- | --- | --- |
| Waiting for a connection: until one of the ten is free, or a new one is open. In the second line, the wait for one of the five is part of it | 10 s, `PANEL_DB_CONNECT_TIMEOUT` | `ENOTFREE`, or `ENOANSWER` when the server takes a connection and says nothing |
| Waiting for a row or a table that somebody else has locked | half the limit of a question, 10 s | The server refuses with `ER_LOCK_WAIT_TIMEOUT`, and the connection goes on |
| A question that the server is working on | nine tenths of it, 18 s | The server stops it and undoes its change: `ER_STATEMENT_TIMEOUT` |
| A question without an answer | 20 s, `PANEL_DB_READ_TIMEOUT` | `ENOANSWER` |
| A transaction in which nothing more is asked | the same, 20 s | The server undoes it and ends the connection, so that its locks are free although the network broke |

- **A connection whose question ran out of time is broken off**, and the next one who needs one opens another. When nothing was heard at all, those that lay idle are given up too, because they are seldom better off.
- **A transaction is over** when one of its questions ran out of time. What the work still asks fails with the same error, and nothing of it is written.
- **When the answer to `COMMIT` is lost**, nobody knows whether the work took effect, and the error is the same as for every other lost answer. A change outside a transaction is its own `COMMIT`. So `isAway` does not say that nothing has happened: before such work is done again, look whether it is there, or give it something that the database lets in only once, such as a unique key.
- **The server keeps these limits itself** (`serverLimits` in `src/connection/options.ts`), and does so when nothing reaches it any more. A `KILL` from the panel would need another connection at the very moment when the database is in trouble. They are settings of MariaDB, from version 10.3 on. MySQL does not know them, so the panel cannot connect to it.
- **Migrations, the loader of datasets** and everything else that uses a `Session` have no limit.
- `Database.close` waits for a second, breaks off what has not ended, and says how many connections that were.

In tests `relayTo(options.server)` from `@panel/db/testing` stands between the program and the database, and can make connections fall silent.

## Settings

What an operator changes while the panel runs stands in the table `config`, one row for each setting.

```ts
const settings = await readSettings(db, ['login_log', 'rememberMeDuration']); // one query for all of them
const log = settings.yesOrNo('login_log', false); // the second value counts when there is no such row
const days = settings.number('rememberMeDuration', 7, { min: 1, max: 3650 });
```

There are `yesOrNo`, `number` (whole numbers), `text` and `list`. An empty text is no, 0, '' or an empty list, as in the old panel. For `yesOrNo` every other text but `0` is yes, as there. A number or a list that does not fit is a `SettingError`, which names the setting and not the value. With `readSettings(db, names, { onMisfit })` a number that does not fit is the caller's default instead, and `onMisfit` gets the error, to write a line in the log: for a setting without which the panel can go on, such as those of the sign-in. Read the settings in each request and keep nothing, so that a change counts at once. Never log them: some are secrets.

## The profiles of the subscriptions

What the operator writes around the nodes of a subscription is too long for `config`. It stands in the table `app_profile`, one row for each format (`clash`, `stash`) with three parts in JSON: `config`, `group_indexes` (the groups that every node is added to) and `group_config`. Without a row, the profile that comes with the program counts.

The order of the keys, whole numbers against floats, and `[]` against `{}` can matter to the program that reads the file. So write the parts with `toPhpJson` and read them with `fromPhpJson`, never with `JSON`.

## Adding a migration

1. Add a file such as `v2/packages/db/migrations/0004-add-passkeys.sql` with the next free number.
2. Write `CREATE TABLE`, `CREATE INDEX`, `ALTER TABLE ... ADD` or `INSERT INTO`, with `IF NOT EXISTS` in the first three and one addition in each `ALTER TABLE`.
3. Run `v2/bin/panel db types` and copy the result, as it says.

`panel check database` refuses everything else. On a table of the old panel a new column must be able to be null or have a default, and there can be no unique key or check, because the old panel's own writes would fail. A new table has no foreign key to an old one, because the old panel could no longer delete rows there.

A migration that was applied is never changed; add another one. MariaDB makes each `CREATE` and `ALTER` final by itself, so a migration that stops halfway is not undone. Run it again and it goes on where it stopped. If a statement failed, correct that statement first; those before it must stay as they are.

## Commands

`panel db status` says where a database stands, `panel db migrate` brings it up to date. They use the `PANEL_DB_*` keys of `configuration.md`. In a slot there is no database until you name one:

```sh
v2/bin/panel run -- env PANEL_DB_NAME=<name> v2/bin/panel db status
```

`migrate` starts only on a database at the old panel's version of the baseline, and never changes that version. It notes what it did in the table `panel_migration`.

## Tests

```ts
import { testDatabase } from '@panel/db/testing';

const { database, options } = await testDatabase(); // at the top of the file
```

Each test file gets a database of its own with the baseline and all migrations, in about half a second. It is removed afterwards. If a run is killed, the next one in the same slot removes what it left.

## Datasets

A dataset is JSON. A value is the text that MariaDB prints for it, or null:

```json
{
  "tables": [
    { "table": "user", "columns": ["id", "email", "money"], "rows": [["1", "a@example.com", "0.10"]] },
    { "table": "invoice", "columns": [], "rows": [] }
  ]
}
```

- Afterwards a table that is named holds exactly these rows, whatever was in it before. The other tables stay as they are, and the ones with rows are listed. To get the same database every time, name every table.
- A column that is left out gets its default. The database must take each value as it is; one that it would have to round or shorten is an error.
- `config` must contain `db_version`.
- A load that fails can leave the named tables half filled. Load again.

In code it is `loadDataset(options, parseDataset(json))` from `@panel/db/tools`. As a command, here for the reference panel, where `<slot>` is the output of `v2/bin/panel slot name`:

```sh
v2/bin/panel run -- env PANEL_DB_HOST=panel-<slot>-ref-web PANEL_DB_NAME=sspanel PANEL_DB_USER=sspanel \
  PANEL_DB_PASSWORD=reference v2/bin/panel db load <file> --into sspanel
```

## Is the baseline right?

`v2/bin/panel host v2/tools/reference/check-schema.sh` lets the old migrations build their database and compares it with the baseline, definition by definition, along with the settings of the old panel's connection. It starts the slot's reference panel anew and removes it at the end. The script says how to take over a new baseline.
