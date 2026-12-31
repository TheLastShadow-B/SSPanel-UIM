import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import type { DatabaseOptions } from '../connection/options.ts';
import { inSession, Session } from '../connection/session.ts';
import { createThrowaway, testServer, type Throwaway } from '../testing/throwaway.ts';
import { readMigration } from './files.ts';
import { migrate, migrationStatus } from './runner.ts';

let made: Throwaway[] = [];
afterEach(async () => {
  await Promise.all(made.map(({ drop }) => drop()));
  made = [];
});
async function oldDatabase(baseline = true): Promise<DatabaseOptions> {
  const throwaway = await createThrowaway(testServer(), { baseline, migrations: [] });
  made.push(throwaway);
  return throwaway.options;
}

const text = {
  first: `CREATE TABLE IF NOT EXISTS passkey (id int PRIMARY KEY, name varchar(20));
INSERT INTO passkey VALUES (1, 'a');
ALTER TABLE user ADD COLUMN IF NOT EXISTS note varchar(20);
INSERT INTO passkey VALUES (2, 'b');`,
  second: 'ALTER TABLE user ADD INDEX IF NOT EXISTS note (note);',
};
const first = readMigration('0001-first.sql', text.first);
const second = readMigration('0002-second.sql', text.second);

const rows = (options: DatabaseOptions, sql: string) => inSession(options, (session) => session.rows(sql));
const run = (options: DatabaseOptions, sql: string) => inSession(options, (session) => session.run(sql));
const passkeys = async (options: DatabaseOptions) =>
  (await rows(options, 'SELECT id FROM passkey')).map(({ id }) => id);
const statesOf = async (options: DatabaseOptions, files = [first, second]) =>
  (await migrationStatus(options, files)).migrations.map(({ state }) => state);

test('each migration is applied once, in order, and the version of the old panel stays', async () => {
  const options = await oldDatabase();
  expect(await statesOf(options)).toEqual(['waiting', 'waiting']);
  expect(await migrate(options, { files: [first] })).toEqual(['0001-first.sql']);
  expect(await statesOf(options)).toEqual(['applied', 'waiting']);
  expect(await migrate(options, { files: [first, second] })).toEqual(['0002-second.sql']);
  expect(await migrate(options, { files: [first, second] })).toEqual([]);
  expect(await passkeys(options)).toEqual([1, 2]);
  expect(await rows(options, "SELECT value FROM config WHERE item = 'db_version'")).toEqual([{ value: '2026121601' }]);
});

describe('it refuses', () => {
  test('a database at another version, or of something else, and leaves it alone', async () => {
    const options = await oldDatabase();
    for (const [version, advice] of [
      ['2026092201', 'php xcat Migration latest'],
      ['2027010100', 'the baseline'],
    ]) {
      await run(options, `UPDATE config SET value = '${version ?? ''}' WHERE item = 'db_version'`);
      await expect(migrate(options, { files: [first] })).rejects.toThrow(`at version ${version ?? ''}`);
      await expect(migrate(options, { files: [first] })).rejects.toThrow(advice);
    }
    const added = `SHOW TABLES WHERE \`Tables_in_${options.name}\` IN ('passkey', 'panel_migration')`;
    expect(await rows(options, added)).toEqual([]);
    const empty = await oldDatabase(false);
    await expect(migrate(empty, { files: [first] })).rejects.toThrow('not a database of the old panel');
    expect(await rows(empty, 'SHOW TABLES')).toEqual([]);
  });

  test('a migration that was applied and has changed, is gone, or gets one in front of it', async () => {
    const options = await oldDatabase();
    const other = readMigration('0002-second.sql', 'CREATE INDEX IF NOT EXISTS theme ON user (theme)');
    await migrate(options, { files: [other] });
    await expect(migrate(options, { files: [second] })).rejects.toThrow(
      '0002-second.sql was applied as 0002-second.sql and has changed',
    );
    await expect(migrate(options, { files: [] })).rejects.toThrow('there is no such file');
    await expect(migrate(options, { files: [first, second] })).rejects.toThrow('0001-first.sql comes before');
    expect((await migrationStatus(options, [second])).problems).toHaveLength(1);
  });

  test('a migration that does more than add', async () => {
    const options = await oldDatabase();
    const drop = readMigration('0001-drop.sql', 'ALTER TABLE user DROP COLUMN theme');
    await expect(migrate(options, { files: [drop] })).rejects.toThrow('0001-drop.sql:1');
    expect(await rows(options, "SHOW COLUMNS FROM user LIKE 'theme'")).toHaveLength(1);
  });

  test('to take something for its own that was there before', async () => {
    const options = await oldDatabase();
    await run(options, 'CREATE TABLE passkey (other text)');
    await expect(migrate(options, { files: [first] })).rejects.toThrow('was there already');
    await run(options, 'DROP TABLE passkey');
    expect(await migrate(options, { files: [first] })).toEqual(['0001-first.sql']);
  });
});

test('after a statement that failed, the rest of the file may be corrected, what has taken effect may not', async () => {
  const options = await oldDatabase();
  const wrong = readMigration('0001-first.sql', text.first.replace("(2, 'b')", "(1, 'secret')"));
  const failure = migrate(options, { files: [wrong] });
  await expect(failure).rejects.toThrow('0001-first.sql:4 statement 4 of 4: the database refused: ER_DUP_ENTRY');
  await expect(failure).rejects.not.toThrow('secret');
  expect(await statesOf(options)).toEqual(['stopped halfway', 'waiting']);
  const rewritten = readMigration('0001-first.sql', text.first.replace("(1, 'a')", "(3, 'a')"));
  await expect(migrate(options, { files: [rewritten] })).rejects.toThrow(
    'has changed in one of its first 3 statements',
  );
  await migrate(options, { files: [first] });
  expect(await passkeys(options)).toEqual([1, 2]);
});

test('two runs at the same time apply everything once', async () => {
  const options = await oldDatabase();
  const both = await Promise.all([1, 2].map(() => migrate(options, { files: [first, second] })));
  expect(both.flat().sort()).toEqual(['0001-first.sql', '0002-second.sql']);
  expect(await passkeys(options)).toEqual([1, 2]);
});

describe('a run that is killed halfway', () => {
  /** Runs the migrations in a program of their own, which stops at the ALTER TABLE because the table is in use. */
  async function killAtAlter(options: DatabaseOptions) {
    const holder = await Session.open(options);
    await holder.run('START TRANSACTION');
    await holder.rows('SELECT id FROM user');
    const program = `
      const { migrate } = await import(${JSON.stringify(resolve(import.meta.dirname, 'runner.ts'))});
      const { readMigration } = await import(${JSON.stringify(resolve(import.meta.dirname, 'files.ts'))});
      const { options, text } = JSON.parse(process.env.INPUT);
      await migrate(options, { files: [readMigration('0001-first.sql', text)] });`;
    const child = spawn(process.execPath, ['--input-type=module', '--eval', program], {
      env: { ...process.env, INPUT: JSON.stringify({ options, text: text.first }) },
      stdio: 'ignore',
    });
    const ended = once(child, 'exit');
    const waiting = async () =>
      holder.rows("SELECT id FROM information_schema.processlist WHERE db = DATABASE() AND info LIKE 'ALTER TABLE%'");
    await expect.poll(waiting, { timeout: 10_000, interval: 20 }).toHaveLength(1);
    const [statement] = await waiting();
    child.kill('SIGKILL');
    expect(await ended).toEqual([null, 'SIGKILL']);
    return { holder, statement: Number(statement?.['id']) };
  }
  const finish = async (options: DatabaseOptions) => {
    expect(await migrate(options, { files: [first, second] })).toEqual(['0001-first.sql', '0002-second.sql']);
    expect(await passkeys(options)).toEqual([1, 2]);
    expect(await rows(options, "SHOW COLUMNS FROM user LIKE 'note'")).toHaveLength(1);
    expect(await statesOf(options)).toEqual(['applied', 'applied']);
  };

  test('while the server goes on with the statement: the next run waits for it, then goes on after it', async () => {
    const options = await oldDatabase();
    const { holder } = await killAtAlter(options);
    await expect(migrate(options, { files: [first], waitSeconds: 0 })).rejects.toThrow('another run is at work');
    const next = finish(options);
    await holder.close();
    await next;
  });

  test('before the statement took effect: the next run repeats it', async () => {
    const options = await oldDatabase();
    const { holder, statement } = await killAtAlter(options);
    await holder.run(`KILL ${statement}`);
    await holder.close();
    expect(await rows(options, "SHOW COLUMNS FROM user LIKE 'note'")).toHaveLength(0);
    expect(await statesOf(options)).toEqual(['stopped halfway', 'waiting']);
    const changed = readMigration('0001-first.sql', `${text.first}\n`);
    await expect(migrate(options, { files: [changed] })).rejects.toThrow('has changed since a run of it was stopped');
    await finish(options);
  });
});
