import { sql } from 'kysely';
import { afterAll, afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import { testDatabase } from '../testing/test-database.ts';
import { openDatabase, transaction, type Unit } from './database.ts';
import { DatabaseError } from './errors.ts';
import { inSecondLine } from './second-line.ts';
import { Session } from './session.ts';

const { database, options } = await testDatabase();
const holder = await Session.open(options);
/** Whoever reads this table waits until the lock is taken away. */
beforeEach(async () => {
  await holder.run('LOCK TABLES config WRITE');
});
afterEach(async () => {
  vi.useRealTimers();
  await holder.run('UNLOCK TABLES');
});
afterAll(() => holder.close());

const read = (db: Unit) => db.selectFrom('config').select('value').where('item', '=', 'db_version').execute();
const right = [{ value: '2026121601' }];
const quick = (db: Unit) => sql`SELECT 1 AS one`.execute(db);
const held = async (): Promise<number> =>
  (
    await sql`SELECT id FROM information_schema.processlist WHERE db = DATABASE() AND state LIKE '%table%lock%'`.execute(
      database.unit(),
    )
  ).rows.length;

function open(maxConnections: number) {
  const own = openDatabase({ ...options, maxConnections });
  onTestFinished(async () => {
    await own.close();
  });
  return { own, db: own.unit() };
}
const codeOf = (work: Promise<unknown>): Promise<unknown> =>
  work.then(
    () => 'no failure',
    (error: unknown) => (error instanceof DatabaseError ? error.code : error),
  );

test('half of the connections are for it, and everybody else passes by those who wait', async () => {
  const { db } = open(5);
  const behind = Array.from({ length: 9 }, () => inSecondLine(() => read(db)));
  await expect.poll(held).toBe(2);
  // these are more than there are connections left
  await Promise.all([1, 2, 3, 4, 5].map(() => quick(db)));
  const ahead = [1, 2, 3].map(() => read(db));
  await expect.poll(held).toBe(5);

  await holder.run('UNLOCK TABLES');
  expect(await Promise.all([...ahead, ...behind])).toEqual(Array(12).fill(right));
});

test('it goes by who began the work, also after a wait and through others', async () => {
  const { db } = open(2);
  const behind = [1, 2, 3].map(() =>
    inSecondLine(async () => {
      await quick(db);
      const before = await Promise.all([quick(db), quick(db)]);
      await transaction(db, (trx) => read(trx));
      return before.length;
    }),
  );
  await expect.poll(held).toBe(1);
  await quick(db);
  expect(await held()).toBe(1);
  await holder.run('UNLOCK TABLES');
  expect(await Promise.all(behind)).toEqual([2, 2, 2]);
});

test('one connection is for both, and a failure gives the place back', async () => {
  const { db } = open(1);
  await holder.run('UNLOCK TABLES');
  for (let i = 0; i < 3; i++) {
    expect(await codeOf(inSecondLine(() => sql`SELECT nothing`.execute(db)))).toBe('ER_BAD_FIELD_ERROR');
  }
  const nowhere = openDatabase({ ...options, maxConnections: 1, server: { host: '127.0.0.1', port: 1 } });
  for (let i = 0; i < 3; i++) expect(await codeOf(inSecondLine(() => read(nowhere.unit())))).toBe('ECONNREFUSED');
  await nowhere.close();
  const stream = (): Promise<string[]> =>
    inSecondLine(async () => {
      const seen: string[] = [];
      for await (const { item } of db.selectFrom('config').select('item').stream()) {
        seen.push(item);
        if (seen.length === 2) break;
      }
      return seen;
    });
  expect((await Promise.all([stream(), stream()])).map(({ length }) => length)).toEqual([2, 2]);
  expect(await inSecondLine(() => read(db))).toEqual(right);
});

test('nobody waits in it without end, and what was given up is not done later', async () => {
  const { db } = open(2);
  const first = inSecondLine(() => read(db));
  await expect.poll(held).toBe(1);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const late = [1, 2].map(() => codeOf(inSecondLine(() => read(db))));
  await vi.advanceTimersByTimeAsync(10_000);
  expect(await Promise.all(late)).toEqual(['ENOTFREE', 'ENOTFREE']);
  vi.useRealTimers();
  await quick(db);
  await holder.run('UNLOCK TABLES');
  expect(await first).toEqual(right);
  expect(await inSecondLine(() => read(db))).toEqual(right);
});

test('closing sends away those who wait in it', async () => {
  const { own, db } = open(2);
  const first = codeOf(inSecondLine(() => read(db)));
  await expect.poll(held).toBe(1);
  const second = codeOf(inSecondLine(() => read(db)));
  const closing = own.close();
  expect(await second).toBe('the connections are closed');
  await holder.run('UNLOCK TABLES');
  expect([await closing, await first]).toEqual([0, 'no failure']);
});
