import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import { sql } from 'kysely';
import { afterEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import { relayTo } from '../testing/relay.ts';
import { testDatabase } from '../testing/test-database.ts';
import { openDatabase, transaction, type Database, type Unit } from './database.ts';
import { DatabaseError } from './errors.ts';
import type { DatabaseOptions } from './options.ts';
import { inSession } from './session.ts';

/** The usual limits: for an answer, and for a connection. */
const [answerMs, connectionMs] = [20_000, 10_000];

const { database, options } = await testDatabase();
const other = database.unit();
/** A table with one row for each test that writes. */
const names = ['too long', 'too long, later', 'locked', 'left', 'over', 'over, later', 'thrown', 'committed'];
await sql`CREATE TABLE kept (name varchar(20) NOT NULL PRIMARY KEY, value varchar(20) NOT NULL) ENGINE=InnoDB`.execute(
  other,
);
await sql`INSERT INTO kept VALUES ${sql.join(names.map((name) => sql`(${name}, 'before')`))}`.execute(other);
const write = (db: Unit, name: string, value: string) =>
  sql`UPDATE kept SET value = ${value} WHERE name = ${name}`.execute(db);
const valueOf = async (name: string): Promise<string | undefined> =>
  (await sql<{ value: string }>`SELECT value FROM kept WHERE name = ${name}`.execute(other)).rows[0]?.value;

/** Time that passes only when the test says so. What the server does goes on. */
const stopTime = (): unknown => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
const pass = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);
afterEach(() => {
  vi.useRealTimers();
});

/** A database of its own behind a relay, with one connection unless it says more. */
async function behindRelay(more: Partial<DatabaseOptions> = {}) {
  const relay = await relayTo(options.server);
  const own = openDatabase({ ...options, server: relay.address, maxConnections: 1, ...more });
  onTestFinished(async () => {
    vi.useRealTimers();
    await own.close();
    await relay.close();
  });
  return { relay, own, db: own.unit() };
}

const failureOf = async (work: Promise<unknown>): Promise<DatabaseError> => {
  const error: unknown = await work.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  if (!(error instanceof DatabaseError)) throw new Error('it did not fail with a DatabaseError', { cause: error });
  return error;
};
/** Says at any moment whether some work has ended. */
function follow(work: Promise<unknown>): { readonly ended: boolean } {
  const state = { ended: false };
  const note = (): void => {
    state.ended = true;
  };
  work.then(note, note);
  return state;
}

const read = (db: Unit) => db.selectFrom('config').select('value').where('item', '=', 'db_version').execute();
const right = [{ value: '2026121601' }];
const idOf = async (db: Unit): Promise<unknown> => (await sql`SELECT CONNECTION_ID() AS id`.execute(db)).rows;

/** Whether the server still has a connection. */
const isKnown = async (id: unknown): Promise<boolean> =>
  (await sql`SELECT 1 FROM information_schema.processlist WHERE id = ${id}`.execute(other)).rows.length > 0;

/** Sends a question that gets no answer, and lets its time run out. */
async function loseOne(relay: Awaited<ReturnType<typeof relayTo>>, ask: () => Promise<unknown>, text = 'db_version') {
  const heard = relay.heard(text);
  const lost = failureOf(ask());
  await heard;
  const state = follow(lost);
  await pass(answerMs - 1);
  expect(state.ended).toBe(false);
  await pass(1);
  return lost;
}

describe('a connection that is silent', () => {
  test('costs a question its answer after 20 seconds, and the next question gets a new connection', async () => {
    const { relay, db } = await behindRelay();
    expect(await read(db)).toEqual(right);
    stopTime();
    relay.silence();
    const error = await loseOne(relay, () => read(db));
    expect(error).toMatchObject({ code: 'ENOANSWER', number: undefined, isAway: true });
    expect(error.message).toBe('the database cannot be used: ENOANSWER, it gave no answer in time');
    expect(error.stack).toContain(import.meta.filename);

    relay.heal();
    expect(await read(db)).toEqual(right);
    expect(relay.opened).toBe(2);
    expect(vi.getTimerCount()).toBe(0);
    // closed in the usual way, the system would go on trying to deliver the question
    expect(relay.reset).toBe(1);
  });

  test('is given up from the first moment on, when the server takes it and says nothing', async () => {
    const { relay, db } = await behindRelay();
    stopTime();
    relay.silence();
    const lost = failureOf(read(db));
    const state = follow(lost);
    await expect.poll(() => relay.opened).toBe(1);
    await pass(connectionMs - 100);
    expect(state.ended).toBe(false);
    await pass(100);
    expect(await lost).toMatchObject({ code: 'ENOANSWER', isAway: true });
    relay.heal();
    expect(await read(db)).toEqual(right);
  });

  test('is seldom the only one: those that lay idle meanwhile are not used any more', async () => {
    const { relay, db } = await behindRelay({ maxConnections: 3 });
    await Promise.all([1, 2, 3].map(() => sql`SELECT SLEEP(0.05)`.execute(db)));
    expect(relay.opened).toBe(3);
    stopTime();
    relay.silence();
    await loseOne(relay, () => read(db));
    relay.heal();
    expect(await Promise.all([1, 2, 3].map(() => read(db)))).toEqual([right, right, right]);
    expect(relay.opened).toBe(6);
  });

  test('all of them at the same moment: everybody hears of it, and all is well right after', async () => {
    const { relay, db } = await behindRelay({ maxConnections: 10 });
    await Promise.all(Array.from({ length: 10 }, () => sql`SELECT SLEEP(0.05)`.execute(db)));
    stopTime();
    relay.silence();
    const asked = Array.from({ length: 15 }, () => failureOf(read(db)));
    const states = asked.map(follow);
    const ended = (): number => states.filter((one) => one.ended).length;
    await pass(connectionMs);
    // these five were never sent
    expect(ended()).toBe(5);
    await pass(answerMs - connectionMs);
    const codes = (await Promise.all(asked)).map(({ code }) => code).sort();
    expect(codes).toEqual([...Array<string>(10).fill('ENOANSWER'), ...Array<string>(5).fill('ENOTFREE')]);
    relay.heal();
    for (const found of await Promise.all(asked.map(() => read(db)))) expect(found).toEqual(right);
    expect(relay.opened).toBe(20);
  });

  test('ends a stream too', async () => {
    const { relay, db } = await behindRelay();
    await read(db);
    stopTime();
    relay.silence('answers');
    const error = await loseOne(relay, async () => {
      for await (const row of db
        .selectFrom('config')
        .select(['item', sql`'db_version'`.as('x')])
        .stream()) {
        expect(row).toBeUndefined();
      }
    });
    expect(error).toMatchObject({ code: 'ENOANSWER' });
    relay.heal();
    expect(await read(db)).toEqual(right);
  });

  test('is noticed as soon as somebody wants, when it is only asked whether it answers', async () => {
    const { relay, own } = await behindRelay();
    await own.ping();
    stopTime();
    relay.silence();
    const lost = failureOf(own.ping(2000));
    await pass(2000);
    expect(await lost).toMatchObject({ code: 'ENOANSWER' });
    relay.heal();
    await own.ping(2000);
  });
});

test('whoever waits for a free connection gives up after 10 seconds, and the others keep their order', async () => {
  const { relay, db } = await behindRelay();
  stopTime();
  const release = Promise.withResolvers<undefined>();
  const has = Promise.withResolvers<undefined>();
  const holder = db.connection().execute(async (own) => {
    await read(own);
    has.resolve(undefined);
    await release.promise;
  });
  await has.promise;
  const first = failureOf(read(db));
  await pass(connectionMs / 2);
  const order: number[] = [];
  const others = [1, 2, 3].map((one) => read(db).then(() => order.push(one)));
  await pass(connectionMs / 2);
  const error = await first;
  expect(error).toMatchObject({ code: 'ENOTFREE', isAway: true });
  expect(error.message).toBe('the database cannot be used: ENOTFREE, no connection was free in time');
  expect(error.stack).toContain(import.meta.filename);
  release.resolve(undefined);
  await Promise.all([holder, ...others]);
  expect(order).toEqual([1, 2, 3]);
  expect(relay.opened).toBe(1);
  expect(vi.getTimerCount()).toBe(0);
});

test('waiting for a connection and opening it have one limit together', async () => {
  const { relay, db } = await behindRelay();
  await read(db);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  relay.silence();
  const heard = relay.heard('db_version');
  const lost = failureOf(read(db));
  await heard;
  // comes so late that the first one gives up while this one waits, and then has to open a connection
  await pass(answerMs - 8000);
  const waiter = failureOf(read(db));
  const state = follow(waiter);
  await pass(8000);
  await lost;
  await expect.poll(() => relay.opened).toBe(2);
  await pass(connectionMs - 8000 - 100);
  expect(state.ended).toBe(false);
  await pass(200);
  expect(await waiter).toMatchObject({ code: 'ENOANSWER' });
});

test('a connection that the server has closed is replaced, and nobody notices', async () => {
  const { relay, db } = await behindRelay();
  const [before] = (await sql<{ id: string }>`SELECT CONNECTION_ID() AS id`.execute(db)).rows;
  await sql`KILL ${sql.raw(String(before?.id))}`.execute(other);
  await expect.poll(() => relay.open).toBe(0);
  // until the program has heard of it as well
  await setImmediate();
  expect(await read(db)).toEqual(right);
  expect(relay.opened).toBe(2);
});

test('a transaction whose connection the server ends in between fails like one that cannot reach it', async () => {
  const { db } = await behindRelay();
  const work = transaction(db, async (trx) => {
    const [own] = (await sql<{ id: string }>`SELECT CONNECTION_ID() AS id`.execute(trx)).rows;
    await sql`KILL ${sql.raw(String(own?.id))}`.execute(other);
    await expect.poll(() => isKnown(own?.id)).toBe(false);
    await write(trx, 'over', 'half');
  });
  expect(await failureOf(work)).toMatchObject({ isAway: true });
  expect(await valueOf('over')).toBe('before');
  expect(await read(db)).toEqual(right);
});

test('the system asks after an idle connection every few seconds, so that one that is dead is noticed', async () => {
  const { relay, db } = await behindRelay();
  await read(db);
  const port = relay.address.port.toString(16).toUpperCase().padStart(4, '0');
  // for each connection: its ends, and the timer that runs. 02 is the one that asks after the other end
  const [timer = ''] = readFileSync('/proc/net/tcp', 'utf8')
    .split('\n')
    .filter((line) => line.trim().split(/\s+/)[2]?.endsWith(`:${port}`))
    .map((line) => line.trim().split(/\s+/)[5] ?? '');
  const [kind, hundredths = ''] = timer.split(':');
  expect(kind).toBe('02');
  expect(Number.parseInt(hundredths, 16)).toBeLessThanOrEqual(1000);
});

describe('the server has limits of its own, so that it ends a question before this program gives it up', () => {
  /** Its limits, in seconds: 1.8 for a question, 1 for a lock. */
  const quick = { readTimeoutMs: 2000 };

  test('they fit the 20 seconds, and are not those of a connection for work on the structure', async () => {
    const limits = sql.raw(
      '@@max_statement_time + 0 AS question, @@innodb_lock_wait_timeout AS row_lock, @@lock_wait_timeout AS table_lock, @@idle_transaction_timeout AS idle',
    );
    const { rows } = await sql`SELECT ${limits}`.execute(other);
    expect(rows).toEqual([{ question: 18, row_lock: '10', table_lock: '10', idle: '20' }]);
    // a migration, and the loader of a dataset, may take as long as they need
    await inSession({ ...options, readTimeoutMs: 1, connectTimeoutMs: 1 }, async (session) => {
      expect(await session.value('SELECT SLEEP(0.1)')).toBe(0);
      expect(await session.value('SELECT @@max_statement_time = @@global.max_statement_time')).toBe(1);
      expect(await session.value('SELECT @@innodb_lock_wait_timeout = @@global.innodb_lock_wait_timeout')).toBe(1);
      expect(await session.value('SELECT @@idle_transaction_timeout = @@global.idle_transaction_timeout')).toBe(1);
    });
  });

  test('a question that runs too long stops there too, writes nothing, and ends its transaction', async () => {
    const { relay, db } = await behindRelay(quick);
    const work = transaction(db, async (trx) => {
      await write(trx, 'too long', 'half');
      const error = await failureOf(sql`UPDATE kept SET value = SLEEP(9) WHERE name LIKE 'too long%'`.execute(trx));
      expect(error).toMatchObject({ code: 'ER_STATEMENT_TIMEOUT', number: 1969, isAway: false });
      // in this database only: the same test can be running in another one
      const running = sql`SELECT info FROM information_schema.processlist WHERE db = DATABASE() AND info LIKE 'UPDATE kept SET value = SLEEP%'`;
      expect((await running.execute(other)).rows).toEqual([]);
      // the work goes on as if nothing had happened
      await write(trx, 'too long, later', 'after');
    });
    expect(await failureOf(work)).toMatchObject({ code: 'ER_STATEMENT_TIMEOUT' });
    expect([await valueOf('too long'), await valueOf('too long, later')]).toEqual(['before', 'before']);
    expect(await read(db)).toEqual(right);
    // its connection was not given back
    expect(relay.opened).toBe(2);
  });

  test.each([
    ['a row', (trx: Unit) => write(trx, 'locked', 'x')],
    ['a table', (trx: Unit) => sql`LOCK TABLES kept WRITE`.execute(trx)],
  ])('whoever waits for %s that is locked hears so, and the connection lives on', async (_, lock) => {
    const { db } = await behindRelay(quick);
    const before = await idOf(db);
    await database
      .unit()
      .connection()
      .execute(async (holder) => {
        await sql`BEGIN`.execute(holder);
        await lock(holder);
        try {
          const error = await failureOf(write(db, 'locked', 'y'));
          expect(error).toMatchObject({ code: 'ER_LOCK_WAIT_TIMEOUT', number: 1205, isAway: false });
          expect(await idOf(db)).toEqual(before);
        } finally {
          await sql`ROLLBACK`.execute(holder);
          await sql`UNLOCK TABLES`.execute(holder);
        }
      });
  });

  test('the locks of a transaction whose connection is gone are free soon, though the server hears nothing', async () => {
    const { relay, db } = await behindRelay(quick);
    const work = transaction(db, async (trx) => {
      await write(trx, 'left', 'half');
      relay.silence();
      await read(trx);
    });
    expect(await failureOf(work)).toMatchObject({ code: 'ENOANSWER' });
    await write(other, 'left', 'other');
    expect(await valueOf('left')).toBe('other');
  });
});

describe('a transaction on a connection that falls silent', () => {
  test('is over, also when the work ignores the error, and nothing of it is written', async () => {
    const { relay, db } = await behindRelay();
    await read(db);
    stopTime();
    const work = transaction(db, async (trx) => {
      await write(trx, 'over', 'half');
      relay.silence();
      await loseOne(relay, () => read(trx));
      relay.heal();
      await write(trx, 'over, later', 'after');
    });
    expect(await failureOf(work)).toMatchObject({ code: 'ENOANSWER' });
    expect([await valueOf('over'), await valueOf('over, later')]).toEqual(['before', 'before']);
    expect(await read(db)).toEqual(right);
  });

  test('fails with what the work threw, although it cannot be rolled back any more', async () => {
    const { relay, db } = await behindRelay();
    await read(db);
    stopTime();
    const work = transaction(db, async (trx) => {
      await write(trx, 'thrown', 'half');
      relay.silence();
      void relay.heard('rollback').then(() => pass(answerMs));
      throw new Error('the reason');
    });
    await expect(work).rejects.toThrow('the reason');
    expect(await valueOf('thrown')).toBe('before');
  });

  test('has taken effect, or not, when the answer to COMMIT is lost: nobody can tell', async () => {
    const { relay, db } = await behindRelay();
    await read(db);
    stopTime();
    const error = await loseOne(
      relay,
      () =>
        transaction(db, async (trx) => {
          await write(trx, 'committed', 'kept');
          relay.silence('answers');
        }),
      // as it is sent: "read committed" comes by too
      '\u0003commit',
    );
    expect(error).toMatchObject({ code: 'ENOANSWER' });
    await expect.poll(() => valueOf('committed')).toBe('kept');
  });
});

describe('closing', () => {
  const closing = (own: Database) => {
    const work = own.close();
    return { work, state: follow(work) };
  };

  test('waits a second for what is running, cuts off what is silent, and says how many', async () => {
    const { relay, own, db } = await behindRelay({ maxConnections: 2 });
    await Promise.all([1, 2].map(() => sql`SELECT SLEEP(0.05)`.execute(db)));
    stopTime();
    relay.silence();
    const asked = [1, 2, 3].map(() => failureOf(read(db)));
    await expect.poll(() => relay.opened).toBe(2);
    const { work, state } = closing(own);
    // this one has not been sent, and will not be
    expect((await asked[2])?.message).toBe('the database cannot be used: the connections are closed');
    await pass(999);
    expect(state.ended).toBe(false);
    await pass(1);
    expect(await work).toBe(2);
    expect((await Promise.all(asked.slice(0, 2))).map(({ isAway }) => isAway)).toEqual([true, true]);
    expect((await failureOf(read(db))).message).toContain('the connections are closed');
    expect(vi.getTimerCount()).toBe(0);
  });

  test('does not wait for a server that takes a connection and says nothing', async () => {
    const { relay, own, db } = await behindRelay();
    stopTime();
    relay.silence();
    const lost = failureOf(read(db));
    await expect.poll(() => relay.opened).toBe(1);
    const { work } = closing(own);
    await pass(1000);
    expect(await work).toBe(1);
    expect((await lost).isAway).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  test('lets a question end that the server is working on', async () => {
    const { relay, own, db } = await behindRelay();
    const heard = relay.heard('SLEEP');
    const running = sql`SELECT SLEEP(0.2) AS slept`.execute(db);
    await heard;
    expect(await own.close()).toBe(0);
    expect((await running).rows).toEqual([{ slept: 0 }]);
    expect(await own.close()).toBe(0);
  });
});
