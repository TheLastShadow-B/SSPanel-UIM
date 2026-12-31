import { openDatabase, sql, transaction } from '@panel/db';
import { testDatabase } from '@panel/db/testing';
import { afterAll, beforeEach, describe, expect, test } from 'vitest';
import type { Feature } from '../../routing/feature.ts';
import { testApp, testRedis } from '../../testing/harness.ts';
import { nodeApi } from './index.ts';
import { nodeMount } from './mount.ts';
import { trafficReport, type UnknownCustomer } from './traffic.ts';

const { database, options } = await testDatabase();
const db = database.unit();
const redis = await testRedis();
// 20:00 in Shanghai on 31 January 2026
const panel = testApp({ features: [nodeApi], redis, database });
const now = panel.clock.now().getTime() / 1000;
// somebody else who works with the same tables
const other = openDatabase(options);
afterAll(() => other.close());

const people = (count: number, more: object = {}): Promise<unknown> =>
  db
    .insertInto('user')
    .values(
      Array.from({ length: count }, (_, at) => ({
        id: BigInt(at + 1),
        email: `${at + 1}@example.com`,
        pass: 'p',
        method: 'm',
        port: at + 1,
        class_expire: '2027-01-01 00:00:00',
        passwd: `passwd-${at + 1}`,
        uuid: `00000000-0000-4000-8000-${String(at + 1).padStart(12, '0')}`,
        api_token: `token-${at + 1}`,
        ...more,
      })),
    )
    .execute();
const log = async (on: boolean): Promise<void> => {
  const value = on ? '1' : '0';
  await db.deleteFrom('config').where('item', '=', 'traffic_log').execute();
  await db.insertInto('config').values({ item: 'traffic_log', value, type: 'bool' }).execute();
};

beforeEach(async () => {
  for (const table of ['user', 'node', 'hourly_usage'] as const) await db.deleteFrom(table).execute();
  await db
    .insertInto('node')
    .values(
      ['1.00', '1.50', '0.00'].map((traffic_rate, at) => ({
        id: BigInt(at + 1),
        name: 'n',
        password: `${at}`,
        traffic_rate,
      })),
    )
    .execute();
  await log(true);
  panel.realTime.advance(60_000);
});

interface Entry {
  readonly user_id?: unknown;
  readonly u: unknown;
  readonly d: unknown;
}
const send = async (entries: readonly Entry[], node = 1, on = panel): Promise<string> => {
  const answer = await on.app.request(
    `/mod_mu/users/traffic?key=${encodeURIComponent('the node key of the tests')}&node_id=${node}`,
    { method: 'POST', headers: { host: 'panel.example.com' }, body: JSON.stringify({ data: entries }) },
  );
  return `${answer.status} ${answer.status === 200 ? await answer.text() : ''}`.trim();
};
const ok = '200 {"ret":1,"msg":"ok"}';

/** Each customer: id, u, d, total, today. */
const booked = async (): Promise<string[]> =>
  (
    await db
      .selectFrom('user')
      .select(['id', 'u', 'd', 'transfer_total', 'transfer_today', 'last_use_time'])
      .orderBy('id')
      .execute()
  ).map((row) => {
    expect(row.last_use_time).toBe(row.transfer_total === '0' ? 0 : now);
    return [row.id, row.u, row.d, row.transfer_total, row.transfer_today].join(' ');
  });
const nodes = async (): Promise<string[]> =>
  (await db.selectFrom('node').select(['node_bandwidth', 'online_user']).orderBy('id').execute()).map(
    (row) => `${row.node_bandwidth} ${row.online_user}`,
  );
const logged = (): Promise<{ user_id: string; date: string; usage: string }[]> =>
  db.selectFrom('hourly_usage').select(['user_id', 'date', 'usage']).orderBy('id').execute();
const at20 = (bytes: number): string => `[${'0,'.repeat(20)}${bytes},0,0,0]`;

test('the rate counts against the quota, and not for what went through', async () => {
  await people(2);
  expect(
    await send(
      [
        { user_id: 2, u: 11, d: 100 },
        { user_id: 1, u: 1, d: 2 },
        { u: 1000, d: 0 },
      ],
      2,
    ),
  ).toBe(ok);
  // 16.5 is rounded up, and today it is added to 150
  expect(await booked()).toEqual(['1 2 3 3 5', '2 17 150 111 167']);
  expect(await nodes()).toEqual(['0 0', '1114 2', '0 0']);
  expect(await logged()).toEqual([
    { user_id: '2', date: '2026-01-31', usage: at20(111) },
    { user_id: '1', date: '2026-01-31', usage: at20(3) },
    { user_id: '0', date: '2026-01-31', usage: at20(1000) },
  ]);

  expect(await send([{ user_id: 2, u: 1, d: 1 }], 3)).toBe(ok);
  expect((await booked())[1]).toBe('2 17 150 113 167');
});

test('large numbers are added exactly where the old panel did, and with 14 digits where it did that', async () => {
  // above 2^53, where a float no longer has every whole number
  await people(1, {
    u: 9007199254740993n,
    d: 5n,
    transfer_total: 9007199254740993n,
    transfer_today: 12345678901234567n,
  });
  expect(await send([{ user_id: 1, u: 2, d: 12345678901235 }])).toBe(ok);
  expect(await booked()).toEqual(['1 9007199254741000 12345678901240 9019544933642230 12358024580136000']);
  await db.updateTable('node').set({ node_bandwidth: 9007199254740993n }).where('id', '=', '1').execute();
  expect(await send([{ user_id: 1, u: 0, d: 2 }])).toBe(ok);
  expect((await nodes())[0]).toBe('9007199254740995 0');
});

describe('at the same moment', () => {
  test('50 reports for the same customers all count, from several nodes and in any order', async () => {
    await people(30);
    const entries = Array.from({ length: 30 }, (_, at) => ({ user_id: at + 1, u: at + 1, d: 1000 }));
    const answers = await Promise.all(
      Array.from({ length: 50 }, (_, at) => send(at % 2 === 0 ? entries : entries.toReversed(), (at % 2) + 1)),
    );
    expect(answers).toEqual(Array(50).fill(ok));
    // 25 with the rate 1, and 25 with the rate 1.5, where a half is rounded up each time
    expect(await booked()).toEqual(
      entries.map(({ user_id, u, d }) => {
        const billed = 25 * u + 25 * Math.ceil(u * 1.5);
        return [user_id, billed, 25 * d + 25 * d * 1.5, 50 * (u + d), billed + 62_500].join(' ');
      }),
    );
    const bytes = entries.reduce((sum, { u, d }) => sum + u + d, 0);
    expect(await nodes()).toEqual([`${25 * bytes} 29`, `${25 * bytes} 29`, '0 0']);
    // one row each, not one for each report
    const usage = (await logged()).sort((a, b) => Number(a.user_id) - Number(b.user_id));
    expect(usage.map((row) => row.usage)).toEqual(entries.map(({ u, d }) => at20(50 * (u + d))));
  });
});

test('a report of 5,000 customers counts each of them', async () => {
  await people(5000);
  const entries = Array.from({ length: 5000 }, (_, at) => ({ user_id: 5000 - at, u: at, d: 1 }));
  expect(await send(entries)).toBe(ok);
  expect(await send(entries)).toBe(ok);
  expect(await booked()).toEqual(
    entries.toReversed().map(({ user_id, u }) => [user_id, 2 * u, 2, 2 * (u + 1), 2 * (u + 1)].join(' ')),
  );
  expect((await logged()).map(({ user_id, usage }) => `${user_id} ${usage}`)).toEqual(
    entries.map(({ user_id, u }) => `${user_id} ${at20(2 * (u + 1))}`),
  );
  expect((await nodes())[0]).toBe(`${2 * entries.reduce((sum, { u, d }) => sum + u + d, 0)} 4999`);
});

test('when the database goes away in the middle nothing is booked, and the same report again counts once', async () => {
  await people(3);
  const entries = [1, 2, 3].map((user_id) => ({ user_id, u: 5, d: 6 }));
  // the report books the customers, and then waits for the row of the node, which somebody else holds
  const answer = await transaction(other.unit(), async (trx) => {
    await trx.selectFrom('node').select('id').where('id', '=', '1').forUpdate().execute();
    const sending = send(entries);
    for (;;) {
      const waiting = await sql<{ id: string }>`
        SELECT id FROM information_schema.PROCESSLIST
        WHERE db = DATABASE() AND id <> CONNECTION_ID() AND info LIKE 'select%node_bandwidth%for update'
      `.execute(trx);
      const [found] = waiting.rows;
      if (!found) continue;
      await sql`KILL CONNECTION ${sql.raw(String(Number(found.id)))}`.execute(trx);
      return sending;
    }
  });
  expect(answer).toBe('500');
  expect(await booked()).toEqual(['1 0 0 0 0', '2 0 0 0 0', '3 0 0 0 0']);
  expect(await logged()).toEqual([]);
  expect(await nodes()).toEqual(['0 0', '0 0', '0 0']);

  expect(await send(entries)).toBe(ok);
  expect(await booked()).toEqual(['1 5 6 11 11', '2 5 6 11 11', '3 5 6 11 11']);
});

test.each<[string, Entry]>([
  ['bytes that are no number', { user_id: 2, u: 'x', d: 1 }],
  ['bytes below zero', { user_id: 2, u: -1, d: 1 }],
  ['more bytes than the row holds', { user_id: 2, u: 1e19, d: 1e19 }],
  ['a customer that is a list', { user_id: [2], u: 1, d: 1 }],
])('%s: nothing of the report is booked', async (_, entry) => {
  await people(3);
  expect(await send([{ user_id: 1, u: 5, d: 6 }, entry, { user_id: 3, u: 5, d: 6 }])).toBe('500');
  expect(await booked()).toEqual(['1 0 0 0 0', '2 0 0 0 0', '3 0 0 0 0']);
  expect(await logged()).toEqual([]);
  expect(await nodes()).toEqual(['0 0', '0 0', '0 0']);
});

describe('a customer who is not there', () => {
  const books = (whenUnknown: UnknownCustomer) => {
    const feature: Feature = {
      name: 'test',
      raw: [nodeMount([{ method: 'post', path: '/users/traffic', handle: trafficReport(whenUnknown) }])],
    };
    return testApp({ features: [feature], redis, database });
  };
  const nobody = ['1 0 0 0 0', '2 0 0 0 0'];
  test.each<[UnknownCustomer, string, string[], string, number]>([
    ['leave out', ok, ['1 5 6 11 11', '2 5 6 11 11'], '33 2', 2],
    ['keep what came before', '500', ['1 5 6 11 11', '2 0 0 0 0'], '0 0', 1],
    ['book nothing', '500', nobody, '0 0', 0],
  ])('%s', async (whenUnknown, answer, customers, node, rows) => {
    await people(2);
    const entries = [1, 9, 2].map((user_id) => ({ user_id, u: 5, d: 6 }));
    expect(await send(entries, 1, books(whenUnknown))).toBe(answer);
    expect(await booked()).toEqual(customers);
    expect((await nodes())[0]).toBe(node);
    expect(await logged()).toHaveLength(rows);
  });
});

test('the first row of a day counts when there are two, and another day has its own', async () => {
  await people(1);
  const day = { user_id: 1n, date: '2026-01-31' };
  await db
    .insertInto('hourly_usage')
    .values([
      { ...day, date: '2026-01-30', usage: '[1]' },
      { ...day, usage: '[7]' },
      { ...day, usage: '[8]' },
    ])
    .execute();
  expect(await send([{ user_id: 1, u: 1, d: 2 }])).toBe(ok);
  expect((await logged()).map(({ usage }) => usage)).toEqual(['[1]', '{"0":7,"20":3}', '[8]']);
});

test('what else is in the log of a day stays as it is', async () => {
  await people(1);
  const kept = String.raw`"\u4e2d\ud83d\udc30\"\\\/\n":1.5`;
  await db
    .insertInto('hourly_usage')
    .values({ user_id: 1n, date: '2026-01-31', usage: `{${kept},"20":9007199254740993}` })
    .execute();
  expect(await send([{ user_id: 1, u: 1, d: 2 }])).toBe(ok);
  expect((await logged()).map(({ usage }) => usage)).toEqual([`{${kept},"20":9007199254740996}`]);
});

test('without the log nothing is written there', async () => {
  await log(false);
  await people(1);
  expect(await send([{ user_id: 1, u: 1, d: 2 }])).toBe(ok);
  expect(await logged()).toEqual([]);
});
