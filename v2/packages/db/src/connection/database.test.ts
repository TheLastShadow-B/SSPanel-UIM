import { connect, createServer } from 'node:net';
import { inspect } from 'node:util';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { testDatabase } from '../testing/test-database.ts';
import { openDatabase, transaction, type Database } from './database.ts';
import { DatabaseError } from './errors.ts';
import type { DatabaseOptions } from './options.ts';
import { inSession } from './session.ts';

const { database, options } = await testDatabase();

const failureOf = async (work: Promise<unknown>): Promise<DatabaseError> => {
  const error: unknown = await work.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  if (!(error instanceof DatabaseError)) throw new Error('it did not fail with a DatabaseError', { cause: error });
  return error;
};

const person = (name: string) => ({
  email: `${name}@example.com`,
  pass: 'p',
  passwd: name,
  uuid: crypto.randomUUID(),
  port: 1024,
  api_token: name,
});

describe('values arrive as the text that was written', () => {
  const zone = process.env['TZ'];
  beforeAll(() => {
    // on 8 March 2026 the clocks there went from 01:59:59 to 03:00:00
    process.env['TZ'] = 'America/New_York';
  });
  afterAll(() => {
    if (zone === undefined) delete process.env['TZ'];
    else process.env['TZ'] = zone;
  });

  test('decimals, 64-bit integers, and a time that a clock never showed', async () => {
    expect(new Date(2026, 2, 8, 2, 30).getHours()).toBe(3);
    const db = database.unit();
    const row = {
      ...person('exact'),
      id: '9007199254740993',
      money: '-9999999999.99',
      transfer_total: '18446744073709551615',
      transfer_enable: 18446744073709551614n,
      class_expire: '2026-03-08 02:30:00',
    };
    await db.insertInto('user').values(row).execute();
    const columns = [
      'id',
      'money',
      'transfer_total',
      'transfer_enable',
      'class_expire',
      'uuid',
      'port',
      'stripe_customer_id',
    ] as const;
    const read = db.selectFrom('user').select(columns).where('id', '=', '9007199254740993');
    const expected = {
      id: '9007199254740993',
      money: '-9999999999.99',
      transfer_total: '18446744073709551615',
      transfer_enable: '18446744073709551614',
      class_expire: '2026-03-08 02:30:00',
      uuid: row.uuid,
      port: 1024,
      stripe_customer_id: null,
    };
    expect(await read.executeTakeFirst()).toEqual(expected);
    // a neighbour that has the same value as a floating-point number is another one
    const near = db.selectFrom('user').select('id');
    expect(await near.where('id', '=', '9007199254740992').execute()).toEqual([]);
    expect(await near.where('id', 'in', ['9007199254740992', '9007199254740994']).execute()).toEqual([]);
    expect(await near.where('transfer_total', '=', '18446744073709551614').execute()).toEqual([]);
  });

  test('the zero date, addresses, and what the database works out', async () => {
    const db = database.unit();
    await db.insertInto('hourly_usage').values({ date: '0000-00-00' }).execute();
    expect(await db.selectFrom('hourly_usage').select('date').execute()).toEqual([{ date: '0000-00-00' }]);
    await db
      .insertInto('online_log')
      .values({ user_id: '1', ip: '2001:db8::1', node_id: 1, first_time: 1, last_time: 2 })
      .execute();
    expect(await db.selectFrom('online_log').select('ip').execute()).toEqual([{ ip: '2001:db8::1' }]);
    const { rows } = await sql`SELECT COUNT(*) AS n, SUM(port) AS total, 0.10 + 0.20 AS sum FROM user`.execute(db);
    expect(rows).toEqual([{ n: '1', total: '1024', sum: '0.30' }]);
  });

  test('a value whose text would be a guess is not sent', async () => {
    const db = database.unit();
    for (const value of [new Date(0), { id: 1 }, Number.NaN, undefined, [1]]) {
      const error = await failureOf(sql`SELECT ${value}`.execute(db));
      expect(error.message).toMatch(/a value of the type \w+ cannot be sent$/);
    }
  });
});

test('an UPDATE reports the rows it changed, as in the old panel, not those it found', async () => {
  const db = database.unit();
  await db.insertInto('user').values(person('changed')).execute();
  const update = () => db.updateTable('user').set({ class: 3 }).where('passwd', '=', 'changed').executeTakeFirst();
  expect((await update()).numUpdatedRows).toBe(1n);
  expect((await update()).numUpdatedRows).toBe(0n);
});

test('a stream can be left early, and its connection used again', async () => {
  const own = openDatabase({ ...options, maxConnections: 1 });
  const db = own.unit();
  const seen: string[] = [];
  for await (const { item } of db.selectFrom('config').select('item').orderBy('id').stream()) {
    seen.push(item);
    if (seen.length === 2) break;
  }
  expect(seen).toEqual(['db_version', 'subscription_renewal_days']);
  expect(await db.selectFrom('config').select('item').where('item', '=', 'db_version').execute()).toHaveLength(1);
  await own.close();
});

describe('a failure', () => {
  const secret = 'a-value-nobody-may-see';

  test('names what it is about, and no value', async () => {
    const db = database.unit();
    await db.insertInto('user').values(person(secret)).execute();
    const duplicate = await failureOf(
      db
        .insertInto('user')
        .values({ ...person('other'), email: `${secret}@example.com` })
        .execute(),
    );
    expect(duplicate).toMatchObject({ code: 'ER_DUP_ENTRY', number: 1062, about: 'email' });
    expect(duplicate.stack).toContain(import.meta.filename);
    const tooLong = await failureOf(
      db.updateTable('user').set({ locale: secret }).where('passwd', '=', secret).execute(),
    );
    expect(tooLong).toMatchObject({ code: 'ER_DATA_TOO_LONG', about: 'locale' });
    const wrongDate = await failureOf(
      db.updateTable('user').set({ class_expire: secret }).where('passwd', '=', secret).execute(),
    );
    const syntax = await failureOf(sql`SELEC ${secret}`.execute(db));
    const stream = await failureOf(
      db
        .selectFrom('user')
        .select(sql.raw(`'${secret}' +`).as('x'))
        .stream()
        .next(),
    );
    for (const error of [duplicate, tooLong, wrongDate, syntax, stream]) {
      expect(error.code).toMatch(/^ER_/);
      expect(inspect(error, { depth: 9, showHidden: true })).not.toContain(secret);
      expect(JSON.stringify(error)).not.toContain(secret);
    }
  });

  test('to connect holds no password', async () => {
    for (const wrong of [{ password: secret }, { password: secret, server: { host: '127.0.0.1', port: 1 } }]) {
      const own = openDatabase({ ...options, ...wrong });
      const error = await failureOf(own.ping());
      expect(error.code).toMatch(/^(ER_ACCESS_DENIED_ERROR|ECONNREFUSED)$/);
      expect(error.isAway).toBe(error.code === 'ECONNREFUSED');
      expect(inspect(error, { depth: 9, showHidden: true })).not.toContain(secret);
      await own.close();
    }
  });

  test('tells a server that is away from a statement that is wrong', () => {
    for (const code of ['ECONNREFUSED', 'ETIMEDOUT', 'EAI_AGAIN', 'PROTOCOL_CONNECTION_LOST']) {
      expect([code, new DatabaseError(code).isAway]).toEqual([code, true]);
    }
    expect(new DatabaseError('ER_CON_COUNT_ERROR', 1040).isAway).toBe(true);
    expect(new DatabaseError('ER_DUP_ENTRY', 1062, 'email').isAway).toBe(false);
    for (const code of ['unknown', 'TypeError', 'ERR_INVALID_ARG_TYPE', 'a value of the type Date cannot be sent']) {
      expect([code, new DatabaseError(code).isAway]).toEqual([code, false]);
    }
  });

  test('of the options is found at once', () => {
    const withOption = (more: Partial<DatabaseOptions>) => () => openDatabase({ ...options, ...more });
    expect(withOption({ tablePrefix: 'x_' })).toThrow('a table prefix is not supported');
    expect(withOption({ charset: 'gbk' })).toThrow('must be utf8mb4');
    expect(withOption({ collation: "x'; DROP" })).toThrow('must be the name of a collation');
  });
});

describe('a transaction', () => {
  const setClass = (db: ReturnType<Database['unit']>, name: string, to: number) =>
    db.updateTable('user').set({ class: to }).where('passwd', '=', name).execute();
  const classOf = async (name: string): Promise<number | undefined> =>
    (await database.unit().selectFrom('user').select('class').where('passwd', '=', name).executeTakeFirst())?.class;

  beforeAll(async () => {
    await database
      .unit()
      .insertInto('user')
      .values([person('one'), person('two')])
      .execute();
  });

  test('takes effect as a whole or not at all', async () => {
    const work = transaction(database.unit(), async (trx) => {
      await setClass(trx, 'one', 9);
      throw new Error('stop');
    });
    await expect(work).rejects.toThrow('stop');
    expect(await classOf('one')).toBe(0);
  });

  test('reads the newest state once it has the lock, although it had read an older one', async () => {
    const seen = await transaction(database.unit(), async (trx) => {
      const read = trx.selectFrom('user').select('class').where('passwd', '=', 'one');
      const before = await read.executeTakeFirstOrThrow();
      await setClass(database.unit(), 'one', 5);
      const locked = await read.forUpdate().executeTakeFirstOrThrow();
      return [before.class, locked.class, (await read.executeTakeFirstOrThrow()).class];
    });
    expect(seen).toEqual([0, 5, 5]);
  });

  /** Two transactions that lock the same two rows in opposite order: the database ends one of them. */
  async function meet(retryDeadlocks: number, swallow = false) {
    const both = Promise.withResolvers<undefined>();
    let started = 0;
    const run = (first: string, second: string, to: number) =>
      transaction(
        database.unit(),
        async (trx) => {
          await setClass(trx, first, to);
          if (++started === 2) both.resolve(undefined);
          await both.promise;
          try {
            await setClass(trx, second, to);
          } catch (error) {
            if (!swallow) throw error;
            await setClass(trx, first, 77);
          }
        },
        { retryDeadlocks },
      );
    const results = await Promise.allSettled([run('one', 'two', 11), run('two', 'one', 12)]);
    return { started, failures: results.flatMap((one) => (one.status === 'rejected' ? [one.reason as unknown] : [])) };
  }

  test('that ends in a deadlock is started again only when that is allowed', async () => {
    const refused = await meet(0);
    expect(refused.started).toBe(2);
    expect(refused.failures).toEqual([expect.objectContaining({ code: 'ER_LOCK_DEADLOCK' })]);
    const allowed = await meet(1);
    expect(allowed).toEqual({ started: 3, failures: [] });
    expect(await classOf('one')).toBe(await classOf('two'));
  });

  test('that ended in a deadlock does not go on, even when the work ignores the error', async () => {
    const { failures } = await meet(0, true);
    expect(failures).toEqual([expect.objectContaining({ code: 'ER_LOCK_DEADLOCK' })]);
    expect([await classOf('one'), await classOf('two')]).not.toContain(77);
  });
});

describe('with separate servers for reading', () => {
  /** Stands for another server: hands everything on to the real one and counts what passes. */
  async function relay() {
    const { server } = options;
    if (!('host' in server)) throw new Error('the server for tests has no host');
    let passed = 0;
    const listener = createServer((client) => {
      const upstream = connect(server.port, server.host);
      client.on('data', () => passed++).pipe(upstream);
      upstream.pipe(client);
      for (const socket of [client, upstream]) socket.on('error', () => socket.destroy());
      client.on('close', () => upstream.destroy());
    });
    await new Promise<void>((resolve) => listener.listen(0, '127.0.0.1', resolve));
    const address = listener.address();
    if (typeof address !== 'object' || address === null) throw new Error('the relay has no port');
    const { port } = address;
    return {
      address: { host: '127.0.0.1', port },
      /** Whether this work sends anything through here. */
      used: async (work: () => Promise<unknown>): Promise<boolean> => {
        const before = passed;
        await work();
        return passed > before;
      },
      close: () => listener.close(),
    };
  }

  test('a unit of work reads there until it writes, and then from the server it wrote to', async () => {
    const reader = await relay();
    const own = openDatabase({ ...options, readServers: [reader.address] });
    const read = (db: ReturnType<Database['unit']>) => () => db.selectFrom('config').select('item').execute();
    const [first, second] = [own.unit(), own.unit()];
    expect(await reader.used(read(first))).toBe(true);
    expect(await reader.used(() => setTheme(first))).toBe(false);
    expect(await reader.used(read(first))).toBe(false);
    expect(await reader.used(read(second))).toBe(true);

    // what takes a lock must take it where the change will be made
    expect(await reader.used(() => second.selectFrom('config').select('item').forUpdate().execute())).toBe(false);
    const third = own.unit();
    expect(await reader.used(() => transaction(third, (trx) => read(trx)()))).toBe(false);
    // and what must not be old is never read from a server that can be behind
    expect(await reader.used(read(own.unit({ newest: true })))).toBe(false);
    await own.close();
    reader.close();
  });

  const setTheme = (db: ReturnType<Database['unit']>) =>
    db.updateTable('user').set({ theme: 'x' }).where('passwd', '=', 'nobody').execute();

  test('one that does not answer is passed over', async () => {
    const reader = await relay();
    const dead = { host: '127.0.0.1', port: 1 };
    const own = openDatabase({ ...options, readServers: [dead, reader.address] });
    for (const db of [own.unit(), own.unit()]) {
      expect(await reader.used(() => db.selectFrom('config').select('item').execute())).toBe(true);
    }
    await own.ping();
    await own.close();
    reader.close();

    const none = openDatabase({ ...options, readServers: [dead] });
    expect((await failureOf(none.ping())).code).toBe('ECONNREFUSED');
    await none.close();
  });
});

test('a connection leaves the rules of the server as they are', async () => {
  const names = "'sql_mode', 'time_zone', 'collation_connection', 'character_set_client', 'tx_isolation'";
  const own = await inSession(options, (session) =>
    session.rows(`SELECT variable_name AS name, session_value AS own, global_value AS server
      FROM information_schema.system_variables WHERE variable_name IN (${names})`),
  );
  expect(own).toHaveLength(5);
  const differing = own.filter((row) => row['own'] !== row['server']).map(({ name }) => name);
  // the connection's own character set is the configuration's business
  expect(differing.filter((name) => name !== 'CHARACTER_SET_CLIENT' && name !== 'COLLATION_CONNECTION')).toEqual([]);
});
