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
- **Failures** are a `DatabaseError` with a `code` such as `ER_DUP_ENTRY` and, where the server names one, the key or column in `about`. They hold no values and no SQL. The stack shows which query it was. `isAway` says that the server could not be reached; the API then answers 503.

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
