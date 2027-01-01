import { openDatabase, sql } from '@panel/db';
import { fromPhpJson } from '@panel/legacy';
import { afterAll, beforeEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { watched } from '../../testing/database.ts';
import type { TestApp } from '../../testing/harness.ts';
import { createLog } from '../../log/log.ts';
import { at20, now, ok, reportBench, today } from './fixture.ts';
import { SetAside } from './set-aside.ts';

const { db, database, options, program, send, begin, people, whileHeld, booked, nodes, hours } = await reportBench();

beforeEach(async () => {
  await begin(['1.00', '1.00']);
  await people(3);
});

const entry = (user_id: unknown, u: unknown = 5, d: unknown = 6) => ({ user_id, u, d });
const missing = 999;
const nobodyBilled = ['1 0 0 0 0', '2 0 0 0 0', '3 0 0 0 0'];
const allBilled = ['1 5 6 11 11', '2 5 6 11 11', '3 5 6 11 11'];
const lockCustomers = '%from user%for update%';

const line = z.object({ level: z.number(), msg: z.string() }).loose();
const inEveryLine = new Set(['level', 'time', 'requestId', 'msg']);
/** What the program warned about, without what every line has. */
const warnings = (panel: TestApp): unknown[] =>
  panel
    .logged()
    .split('\n')
    .filter((text) => text !== '')
    .map((text) => line.parse(JSON.parse(text)))
    .filter(({ level }) => level === 40)
    .map((said) => {
      expect(said.msg).toBe('a part of a report of traffic was set aside');
      return Object.fromEntries(Object.entries(said).filter(([name]) => !inEveryLine.has(name)));
    });
const unknown = { customer: String(missing), u: '5', d: '6', reason: 'customer-unknown' };

describe('a customer who is not there', () => {
  test.each<[string, readonly number[]]>([
    ['first', [missing, 1, 2, 3]],
    ['in the middle', [1, missing, 2, 3]],
    ['last', [1, 2, 3, missing]],
    ['twice', [missing, 1, 2, missing, 3]],
  ])('%s: everybody else is billed once, and the node and the log know of them', async (_, ids) => {
    const panel = program();
    expect(
      await send(
        panel,
        'traffic',
        ids.map((id) => entry(id)),
      ),
    ).toBe(ok);
    expect(await booked()).toEqual(allBilled);
    expect(await nodes()).toEqual([`${11 * ids.length} ${ids.length - 1}`, '0 0']);
    expect(await hours()).toEqual(['1', '2', '3'].map((user_id) => ({ user_id, date: today, usage: at20(11) })));
    const count = ids.filter((id) => id === missing).length;
    expect(warnings(panel)).toEqual([{ node: 1, count, notBilled: count, entries: Array(count).fill(unknown) }]);
  });

  test('alone, and two of them: the node counts the traffic, and nobody is billed', async () => {
    const panel = program();
    expect(await send(panel, 'traffic', [entry(missing)])).toBe(ok);
    expect(await nodes()).toEqual(['11 0', '0 0']);
    expect(await send(panel, 'traffic', [entry(missing), entry(missing + 1)])).toBe(ok);
    expect(await nodes()).toEqual(['33 1', '0 0']);
    expect(await booked()).toEqual(nobodyBilled);
    expect(await hours()).toEqual([]);
    expect(warnings(panel)).toEqual([
      { node: 1, count: 1, notBilled: 1, entries: [unknown] },
      { node: 1, count: 2, notBilled: 2, entries: [unknown, { ...unknown, customer: '1000' }] },
    ]);
  });
});

describe('an entry that cannot be booked costs nobody else anything', () => {
  /** What the log says of the entry, and what the node counts of it. */
  test.each<[unknown, string, unknown?, unknown?, number?]>([
    ['abc', 'customer-unknown a text 5 6'],
    ['2.5', 'customer-unknown 2.5 5 6'],
    [2.5, 'customer-unknown 2.5 5 6'],
    [-2, 'customer-unknown -2 5 6'],
    [[2], 'customer-unknown a list 5 6'],
    [{ id: 2 }, 'customer-unknown an object 5 6'],
    [{}, 'customer-unknown an object 5 6'],
    [1e30, 'customer-unknown 1e+30 5 6'],
    ['123456789012345678901234567890', 'customer-unknown 12345678901234567890… 5 6'],
    [2, 'amount-unreadable 2 a text 6', 'abc', 6, 0],
    [2, 'amount-unreadable 2 a text 6', '', 6, 0],
    [2, 'amount-unreadable 2 5 a list', 5, [1], 0],
    [2, 'amount-unreadable 2 an object 6', { a: 1 }, 6, 0],
    [missing, 'amount-unreadable 999 a text 6', 'abc', 6, 0],
    [2, 'amount-out-of-range 2 -1 6', -1, 6, 5],
    [2, 'amount-out-of-range 2 5 -6', 5, -6, -1],
  ])('customer %j: %s', async (customer, said, u = 5, d = 6, counted = 11) => {
    const panel = program();
    expect(await send(panel, 'traffic', [entry(1), entry(customer, u, d), entry(3)])).toBe(ok);
    expect(await booked()).toEqual(['1 5 6 11 11', '2 0 0 0 0', '3 5 6 11 11']);
    expect(await nodes()).toEqual([`${22 + counted} 2`, '0 0']);
    expect((await hours()).map(({ user_id, usage }) => `${user_id} ${usage}`)).toEqual([
      `1 ${at20(11)}`,
      `3 ${at20(11)}`,
    ]);
    const { entries } = z.object({ entries: z.array(z.record(z.string(), z.string())) }).parse(warnings(panel)[0]);
    expect(entries.map((one) => `${one['reason']} ${one['customer']} ${one['u']} ${one['d']}`)).toEqual([said]);
  });

  test.each([[0], [null], [''], [false], ['0'], [[]], [undefined]])(
    'customer %j is nobody: the log says so, and everything else is as it always was',
    async (nobody) => {
      const panel = program();
      expect(await send(panel, 'traffic', [entry(1), { user_id: nobody, u: 5, d: 6 }, entry(3)])).toBe(ok);
      expect(await booked()).toEqual(['1 5 6 11 11', '2 0 0 0 0', '3 5 6 11 11']);
      expect(await nodes()).toEqual(['33 2', '0 0']);
      expect((await hours()).map(({ user_id }) => user_id)).toEqual(['1', '0', '3']);
      expect(warnings(panel)).toMatchObject([{ count: 1, notBilled: 1, entries: [{ reason: 'customer-unknown' }] }]);
    },
  );

  test('when all of them are set aside, the node hears ok all the same', async () => {
    const panel = program();
    expect(await send(panel, 'traffic', [entry(missing), entry(1, 'x'), entry(2, -7, 1)])).toBe(ok);
    expect(await booked()).toEqual(nobodyBilled);
    expect(await nodes()).toEqual(['5 2', '0 0']);
    expect(await hours()).toEqual([]);
    expect(warnings(panel)).toMatchObject([{ count: 3, notBilled: 3 }]);
  });

  test('of two entries for the same customer, the one that can be booked is', async () => {
    const panel = program();
    expect(await send(panel, 'traffic', [entry(2), entry(2, -100), entry(2, 1, 1)])).toBe(ok);
    expect(await booked()).toEqual(['1 0 0 0 0', '2 6 7 13 13', '3 0 0 0 0']);
    expect(await hours()).toEqual([{ user_id: '2', date: today, usage: at20(13) }]);
    expect(warnings(panel)).toMatchObject([{ count: 1, entries: [{ customer: '2', u: '-100' }] }]);
  });
});

describe('at the borders of the columns', () => {
  const most = 18446744073709551615n;
  // a number above 2^63 keeps 14 digits on its way to the database, and this is the last one that fits then
  const last = 18446744073709000000n;

  // u, d, total and today of customer 2, before and after; when it is not billed, nothing of the row changes
  test.each<[string, Record<string, bigint>, unknown, string | undefined]>([
    ['down to nothing', { u: 5n, transfer_today: 5n, transfer_total: 5n }, -5, '0 6 6 6'],
    ['below nothing', { u: 5n, transfer_today: 50n, transfer_total: 50n }, -6, undefined],
    ['above what a whole number of PHP holds', { u: 2n ** 63n - 1n }, 1, '9223372036854800000 6 7 7'],
    ['the largest that fits', { u: last }, 1, `${last} 6 7 7`],
    ['the largest of the column', { u: most }, 1, undefined],
    ['the largest of the column, and nothing more', { u: most }, 0, undefined],
    ['only the total does not fit', { transfer_total: most }, 1, undefined],
    ['only what was used today does not fit', { transfer_today: most }, 1, undefined],
  ])('%s', async (_, before, u, after) => {
    await db
      .updateTable('user')
      .set({ ...before, last_use_time: 7 })
      .where('id', '=', '2')
      .execute();
    const rows = async () =>
      (
        await db
          .selectFrom('user')
          .select(['u', 'd', 'transfer_total', 'transfer_today', 'last_use_time'])
          .orderBy('id')
          .execute()
      ).map((row) => Object.values(row).join(' '));
    const [, was] = await rows();
    const panel = program();
    expect(await send(panel, 'traffic', [entry(1), entry(2, u), entry(3)])).toBe(ok);
    const other = `5 6 11 11 ${now}`;
    expect(await rows()).toEqual([other, after === undefined ? was : `${after} ${now}`, other]);
    expect(warnings(panel)).toHaveLength(after === undefined ? 1 : 0);
  });

  test.each([
    ['the sum is too large', 0n, 1e30],
    ['the node has no room left', most, 5],
    ['the sum is below nothing', 10n, -100],
  ])('of the node: %s, so its total stays and the customers are billed', async (_, before, u) => {
    await db.updateTable('node').set({ node_bandwidth: before }).where('id', '=', '1').execute();
    const panel = program();
    expect(await send(panel, 'traffic', [entry(1), entry(missing, u), entry(3)])).toBe(ok);
    expect(await booked()).toEqual(['1 5 6 11 11', '2 0 0 0 0', '3 5 6 11 11']);
    expect(await nodes()).toEqual([`${before} 2`, '0 0']);
    expect(warnings(panel)).toMatchObject([{ node: 1, count: 1, nodeTotal: 'out-of-range' }]);
  });

  test('a node without room is in the log also when every entry was booked', async () => {
    await db.updateTable('node').set({ node_bandwidth: most }).where('id', '=', '1').execute();
    const panel = program();
    expect(
      await send(
        panel,
        'traffic',
        [1, 2, 3].map((id) => entry(id)),
      ),
    ).toBe(ok);
    expect(await booked()).toEqual(allBilled);
    expect(warnings(panel)).toEqual([{ node: 1, count: 0, notBilled: 0, nodeTotal: 'out-of-range', entries: [] }]);
  });
});

describe('a record of a day that is damaged', () => {
  const day = (usage: string, user_id = 2n) =>
    db.insertInto('hourly_usage').values({ user_id, date: today, usage }).execute();

  test.each([
    '5',
    '"text"',
    'true',
    '{"20":"x"}',
    '{"20":[1]}',
    // what the database takes for JSON and PHP does not
    '{"20":7,"x":1.}',
    // no number of a program is that large
    '{"20":1e999}',
    '[1e999]',
  ])('%s stays as it is, and the customer is billed like everybody else, with each report', async (usage) => {
    await day(usage);
    const panel = program();
    for (const times of [1, 2]) {
      // other bytes each time
      expect(
        await send(
          panel,
          'traffic',
          [1, 2, 3].map((id) => ({ ...entry(id), times })),
        ),
      ).toBe(ok);
      const billed = [5 * times, 6 * times, 11 * times, 11 * times].join(' ');
      expect(await booked()).toEqual([1, 2, 3].map((id) => `${id} ${billed}`));
      expect(await hours()).toEqual([
        { user_id: '2', date: today, usage },
        { user_id: '1', date: today, usage: at20(11 * times) },
        { user_id: '3', date: today, usage: at20(11 * times) },
      ]);
    }
    expect(await nodes()).toEqual(['66 2', '0 0']);
    const said = {
      node: 1,
      count: 1,
      notBilled: 0,
      entries: [{ customer: '2', u: '5', d: '6', reason: 'day-damaged' }],
    };
    expect(warnings(panel)).toEqual([said, said]);
  });

  // that it names nobody is told, and that is enough
  test('of traffic without a customer costs nobody anything either', async () => {
    await day('5', 0n);
    const panel = program();
    expect(await send(panel, 'traffic', [entry(1), { u: 5, d: 6 }])).toBe(ok);
    expect((await booked())[0]).toBe('1 5 6 11 11');
    expect((await hours()).map(({ usage }) => usage)).toEqual(['5', at20(11)]);
    expect(warnings(panel)).toMatchObject([
      { count: 1, notBilled: 1, entries: [{ customer: null, reason: 'customer-unknown' }] },
    ]);
  });

  test('is not looked at while the log is off', async () => {
    await day('5');
    await db.updateTable('config').set({ value: '0' }).where('item', '=', 'traffic_log').execute();
    const panel = program();
    expect(await send(panel, 'traffic', [entry(2)])).toBe(ok);
    expect(warnings(panel)).toEqual([]);
  });
});

describe('a report with an entry that is set aside', () => {
  const entries = [1, missing, 2, 3].map((id) => entry(id));

  test('is billed once for each of two nodes that send it four times and hang up in between', async () => {
    const panel = program();
    const { last } = await whileHeld(async ({ trx, waiting }) => {
      await trx.selectFrom('user').select('id').where('id', '=', '1').forUpdate().execute();
      for (let count = 0; count < 3; count++) {
        const node = new AbortController();
        for (const id of [1, 2]) void send(panel, 'traffic', entries, { node: id, signal: node.signal });
        await waiting(2, lockCustomers);
        node.abort();
      }
      return { last: [1, 2].map((id) => send(panel, 'traffic', entries, { node: id })) };
    });
    expect(await Promise.all(last)).toEqual([ok, ok]);
    for (const node of [1, 2]) expect(await send(panel, 'traffic', entries, { node })).toBe(ok);
    expect(await booked()).toEqual([1, 2, 3].map((id) => `${id} 10 12 22 22`));
    expect(await nodes()).toEqual(['44 3', '44 3']);
    expect((await hours()).map(({ usage }) => usage)).toEqual(Array(3).fill(at20(22)));
    // once for each node, and not for each time that it was sent
    expect(warnings(panel)).toMatchObject([{ count: 1 }, { count: 1 }]);
  });

  test('that is taken back, because nobody waits for its answer, says nothing', async () => {
    const panel = program();
    const node = new AbortController();
    const { answer } = await whileHeld(async ({ trx, waiting }) => {
      await trx.selectFrom('user').select('id').where('id', '=', '1').forUpdate().execute();
      const sent = send(panel, 'traffic', entries, { signal: node.signal });
      await waiting(1, lockCustomers);
      node.abort();
      return { answer: sent };
    });
    expect(await answer).toBe('499');
    expect(await booked()).toEqual(nobodyBilled);
    expect(warnings(panel)).toEqual([]);
  });

  test.each([
    ['the customers', 'user', lockCustomers],
    ['the node', 'node', 'select%node_bandwidth%for update'],
  ] as const)(
    'fails as a whole when the connection breaks while it waits for %s, and counts when it comes again',
    async (_, table, like) => {
      const panel = program();
      const answer = await whileHeld(async ({ trx, waiting, end }) => {
        await trx.selectFrom(table).select('id').where('id', '=', '1').forUpdate().execute();
        const sent = send(panel, 'traffic', entries);
        const [connection = ''] = await waiting(1, like);
        await end(connection);
        return sent;
      });
      expect(answer).toBe('500');
      expect(await booked()).toEqual(nobodyBilled);
      expect(await nodes()).toEqual(['0 0', '0 0']);
      expect(await hours()).toEqual([]);
      expect(warnings(panel)).toEqual([]);
      expect(await send(panel, 'traffic', entries)).toBe(ok);
      expect(await booked()).toEqual(allBilled);
      expect(warnings(panel)).toHaveLength(1);
    },
  );

  test.each([
    ['a customer', 'user', 'port <> 2 OR u = 0'],
    ['a day', 'hourly_usage', 'user_id <> 2'],
    ['the node', 'node', 'node_bandwidth = 0'],
  ])('fails as a whole when the database refuses to write %s', async (_, table, rule) => {
    const panel = program();
    await sql`ALTER TABLE ${sql.table(table)} ADD CONSTRAINT of_the_test CHECK (${sql.raw(rule)})`.execute(db);
    try {
      expect(await send(panel, 'traffic', entries)).toBe('500');
    } finally {
      await sql`ALTER TABLE ${sql.table(table)} DROP CONSTRAINT of_the_test`.execute(db);
    }
    expect(await booked()).toEqual(nobodyBilled);
    expect(await nodes()).toEqual(['0 0', '0 0']);
    expect(await hours()).toEqual([]);
    expect(warnings(panel)).toEqual([]);
    expect(await send(panel, 'traffic', entries)).toBe(ok);
    expect(await booked()).toEqual(allBilled);
  });

  test('fails as a whole when something goes wrong after all of it was written', async () => {
    const answered = (statement: string): void => {
      if (statement === 'Update node_report') throw new Error('the database went away');
    };
    const panel = program({ on: watched(database, { answered }) });
    expect(await send(panel, 'traffic', entries)).toBe('500');
    expect(await booked()).toEqual(nobodyBilled);
    expect(warnings(panel)).toEqual([]);
  });

  test('fails as a whole when a lock does not come', async () => {
    // it gives up after a second
    const impatient = openDatabase({ ...options, readTimeoutMs: 2000 });
    afterAll(() => impatient.close());
    const panel = program({ on: impatient });
    const answer = await whileHeld(async ({ trx }) => {
      await trx.selectFrom('user').select('id').where('id', '=', '2').forUpdate().execute();
      return { said: await send(panel, 'traffic', entries) };
    });
    expect(answer.said).toBe('500');
    expect(await booked()).toEqual(nobodyBilled);
    expect(warnings(panel)).toEqual([]);
  });
});

test('the log is one line of a bounded length, and repeats nothing that could be a secret', async () => {
  const panel = program();
  const secret = 'canary-of-a-customer@example.com';
  const entries = [
    entry(secret, secret, secret),
    entry('7'.repeat(5000), [secret], { [secret]: secret }),
    entry('192.0.2.77', '+1 555 0100', true),
    ...Array.from({ length: 5000 }, (_, at) => ({ ...entry(100_000 + at), email: secret })),
  ];
  expect(await send(panel, 'traffic', [...entries, entry(1)])).toBe(ok);
  expect((await booked())[0]).toBe('1 5 6 11 11');
  expect(warnings(panel)).toMatchObject([{ count: 5003, notBilled: 5003 }]);
  const lines = panel.logged().split('\n');
  const warning = lines.find((text) => text.includes('set aside')) ?? '';
  expect(warning.length).toBeLessThan(2500);
  expect(z.object({ entries: z.array(z.unknown()) }).parse(JSON.parse(warning)).entries).toHaveLength(20);
  for (const text of ['canary', 'example.com', '192.0.2.77', '555', 'the node key of the tests', '7'.repeat(21)]) {
    expect(panel.logged()).not.toContain(text);
  }
});

describe('what the log repeats of a value', () => {
  const saidOf = (value: string): unknown => {
    let text = '';
    const aside = new SetAside();
    aside.add(fromPhpJson(`{"user_id":${value},"u":1,"d":2}`, { objects: true }), 'customer-unknown');
    aside.write(createLog({ now: () => new Date(0) }, 'trace', { write: (more) => void (text += more) }), '1');
    return z.object({ entries: z.tuple([z.object({ customer: z.unknown() })]) }).parse(JSON.parse(text)).entries[0]
      .customer;
  };

  test.each([
    ['7', '7'],
    ['-7', '-7'],
    ['1.5', '1.5'],
    ['1e-7', '1e-7'],
    ['true', 'true'],
    ['"7"', '7'],
    ['"-7"', '-7'],
    ['"+7"', '+7'],
    ['"70.25"', '70.25'],
    ['"70e25"', '70e25'],
    ['"7E+25"', '7E+25'],
    ['"7.5e-25"', '7.5e-25'],
    ['"18446744073709551615"', '18446744073709551615'],
    ['"184467440737095516150"', '18446744073709551615…'],
    ['18446744073709551616000', '1.8446744073709552e+…'],
  ])('a number in every way of writing it: %s', (value, said) => {
    expect(saidOf(value)).toBe(said);
  });

  test.each([
    'x7',
    '7x',
    'x7x',
    '7.x',
    '7.5x',
    '7x5',
    '7e',
    '7ex',
    '7e5x',
    '7e+',
    '7e+x5',
    '-',
    '+-7',
    '7 7',
    '7.',
    '',
  ])('of %j only that it is a text', (value) => {
    expect(saidOf(JSON.stringify(value))).toBe('a text');
  });

  test('of nothing, a list and an object what they are', () => {
    expect(['null', '[7]', '{"a":7}'].map(saidOf)).toEqual([null, 'a list', 'an object']);
  });
});
