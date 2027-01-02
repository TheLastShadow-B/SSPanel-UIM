import { sql } from '@panel/db';
import { beforeEach, describe, expect, test } from 'vitest';
import { watched, withoutSetting } from '../../testing/database.ts';
import { at20, ok, reportBench, today } from './fixture.ts';

const { db, database, program, send: sendTo, begin, people, whileHeld, booked, nodes, hours } = await reportBench();
const panel = program();

beforeEach(() => begin(['1.00', '1.50', '0.00']));

interface Entry {
  readonly user_id?: unknown;
  readonly u: unknown;
  readonly d: unknown;
}
const send = (entries: readonly Entry[], node = 1, on = panel): Promise<string> =>
  sendTo(on, 'traffic', entries, { node });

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
  expect(await hours()).toEqual([
    { user_id: '2', date: today, usage: at20(111) },
    { user_id: '1', date: today, usage: at20(3) },
    { user_id: '0', date: today, usage: at20(1000) },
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

test('50 reports at the same moment for the same customers all count, from several nodes and in any order', async () => {
  await begin(Array.from({ length: 50 }, (_, at) => (at % 2 === 0 ? '1.00' : '1.50')));
  await people(30);
  const entries = Array.from({ length: 30 }, (_, at) => ({ user_id: at + 1, u: at + 1, d: 1000 }));
  // each of them books two at a time
  const programs = Array.from({ length: 5 }, () => program());
  const answers = await Promise.all(
    Array.from({ length: 50 }, (_, at) =>
      send(at % 3 === 0 ? entries : entries.toReversed(), at + 1, programs[at % programs.length]),
    ),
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
  expect(await nodes()).toEqual(Array(50).fill(`${bytes} 29`));
  // one row each, not one for each report
  const usage = (await hours()).sort((a, b) => Number(a.user_id) - Number(b.user_id));
  expect(usage.map((row) => row.usage)).toEqual(entries.map(({ u, d }) => at20(50 * (u + d))));
});

describe('what others do with the same rows meanwhile', () => {
  const lockCustomers = '%from user%for update%';

  test.each([
    ['from the last to the first', (at: number) => 700 - at],
    ['from the first to the last', (at: number) => at + 1],
    ['all mixed up', (at: number) => ((at * 303) % 700) + 1],
  ])('customers are locked in the order of their ids, also when they come %s', async (_, idAt) => {
    // more than are locked with one statement
    await people(700);
    const entries = Array.from({ length: 700 }, (_, at) => ({ user_id: idAt(at), u: 1, d: 1 }));
    const { answer } = await whileHeld(async ({ trx, waiting }) => {
      await trx.selectFrom('user').select('id').where('id', '=', '600').forUpdate().execute();
      const sent = send(entries);
      await waiting(1, lockCustomers);
      const isFree = async (id: number): Promise<boolean> => {
        const free = await db
          .selectFrom('user')
          .select('id')
          .where('id', '=', String(id))
          .forUpdate()
          .skipLocked()
          .execute();
        return free.length === 1;
      };
      // it waits for number 600, so it has those before and none of those behind
      expect(await Promise.all([1, 599, 601, 700].map(isFree))).toEqual([false, false, true, true]);
      return { answer: sent };
    });
    expect(await answer).toBe(ok);
  });

  test('a report that a deadlock has ended is booked once after it', async () => {
    await people(100);
    const entries = [1, 2].map((user_id) => ({ user_id, u: 5, d: 6 }));
    const { answer } = await whileHeld(async ({ trx, waiting }) => {
      // the database ends whoever has changed less
      await trx.updateTable('user').set({ port: 1 }).where('id', '>', '2').execute();
      await trx.selectFrom('user').select('id').where('id', '=', '2').forUpdate().execute();
      const sent = send(entries);
      await waiting(1, lockCustomers);
      await trx.selectFrom('user').select('id').where('id', '=', '1').forUpdate().execute();
      return { answer: sent };
    });
    expect(await answer).toBe(ok);
    expect((await booked()).slice(0, 3)).toEqual(['1 5 6 11 11', '2 5 6 11 11', '3 0 0 0 0']);
    expect((await nodes())[0]).toBe('22 1');
  });

  test('what they write into the day of a customer or for the node is not lost', async () => {
    await people(1);
    await db
      .insertInto('hourly_usage')
      .values({ user_id: 1n, date: today, usage: at20(1) })
      .execute();
    for (const { change, like, count } of [
      {
        change: sql`UPDATE hourly_usage SET \`usage\` = ${at20(1000)}`,
        like: '%from hourly_usage%for update%',
        count: 1,
      },
      {
        change: sql`UPDATE node SET node_bandwidth = 1000 WHERE id = 1`,
        like: 'select%node_bandwidth%for update',
        count: 2,
      },
    ]) {
      const { answer } = await whileHeld(async ({ trx, waiting }) => {
        await change.execute(trx);
        const sent = send([{ user_id: 1, u: count, d: 0 }]);
        await waiting(1, like);
        return { answer: sent };
      });
      expect(await answer).toBe(ok);
    }
    expect((await hours()).map(({ usage }) => usage)).toEqual([at20(1003)]);
    expect((await nodes())[0]).toBe('1002 0');
  });

  test('when the node is removed, its customers are booked all the same', async () => {
    const on = program();
    await people(2);
    const { answer } = await whileHeld(async ({ trx, waiting }) => {
      await trx.selectFrom('user').select('id').where('id', '=', '1').forUpdate().execute();
      const sent = send(
        [1, 2].map((user_id) => ({ user_id, u: 5, d: 6 })),
        2,
        on,
      );
      await waiting(1, lockCustomers);
      await db.deleteFrom('node').where('id', '=', '2').execute();
      return { answer: sent };
    });
    expect(await answer).toBe(ok);
    // with the rate that it had
    expect(await booked()).toEqual(['1 8 9 11 17', '2 8 9 11 17']);
    expect(await hours()).toHaveLength(2);
    expect(await nodes()).toEqual(['0 0', '0 0']);
    // and nothing was wrong with the report
    expect(on.logged()).not.toContain('set aside');
  });
});

test('a report of 5,000 customers counts each of them', async () => {
  await people(5000);
  const entries = Array.from({ length: 5000 }, (_, at) => ({ user_id: 5000 - at, u: at, d: 1 }));
  expect(await send(entries)).toBe(ok);
  expect(await send(entries.toReversed())).toBe(ok);
  expect(await booked()).toEqual(
    entries.toReversed().map(({ user_id, u }) => [user_id, 2 * u, 2, 2 * (u + 1), 2 * (u + 1)].join(' ')),
  );
  expect((await hours()).map(({ user_id, usage }) => `${user_id} ${usage}`)).toEqual(
    entries.map(({ user_id, u }) => `${user_id} ${at20(2 * (u + 1))}`),
  );
  expect((await nodes())[0]).toBe(`${2 * entries.reduce((sum, { u, d }) => sum + u + d, 0)} 4999`);
});

test('when the database goes away in the middle nothing is booked, and the same report again counts once', async () => {
  await people(3);
  const entries = [1, 2, 3].map((user_id) => ({ user_id, u: 5, d: 6 }));
  // the report books the customers, and then waits for the row of the node, which somebody else holds
  const answer = await whileHeld(async ({ trx, waiting, end }) => {
    await trx.selectFrom('node').select('id').where('id', '=', '1').forUpdate().execute();
    const sent = send(entries);
    const [connection = ''] = await waiting(1, 'select%node_bandwidth%for update');
    await end(connection);
    return sent;
  });
  expect(answer).toBe('500');
  expect(await booked()).toEqual(['1 0 0 0 0', '2 0 0 0 0', '3 0 0 0 0']);
  expect(await hours()).toEqual([]);
  expect(await nodes()).toEqual(['0 0', '0 0', '0 0']);

  expect(await send(entries)).toBe(ok);
  expect(await booked()).toEqual(['1 5 6 11 11', '2 5 6 11 11', '3 5 6 11 11']);
});

test('the first row of a day counts when there are two, and another day has its own', async () => {
  await people(1);
  const day = { user_id: 1n, date: today };
  await db
    .insertInto('hourly_usage')
    .values([
      { ...day, date: '2026-01-30', usage: '[1]' },
      { ...day, usage: '[7]' },
      { ...day, usage: '[8]' },
    ])
    .execute();
  expect(await send([{ user_id: 1, u: 1, d: 2 }])).toBe(ok);
  expect((await hours()).map(({ usage }) => usage)).toEqual(['[1]', '{"0":7,"20":3}', '[8]']);
});

test('what else is in the log of a day stays as it is', async () => {
  await people(1);
  const kept = String.raw`"\u4e2d\ud83d\udc30\"\\\/\n":1.5`;
  await db
    .insertInto('hourly_usage')
    .values({ user_id: 1n, date: today, usage: `{${kept},"20":9007199254740993}` })
    .execute();
  expect(await send([{ user_id: 1, u: 1, d: 2 }])).toBe(ok);
  expect((await hours()).map(({ usage }) => usage)).toEqual([`{${kept},"20":9007199254740996}`]);
});

test('without the log nothing is written there', async () => {
  await db.updateTable('config').set({ value: '0' }).where('item', '=', 'traffic_log').execute();
  await people(1);
  expect(await send([{ user_id: 1, u: 1, d: 2 }])).toBe(ok);
  expect(await hours()).toEqual([]);
});

test('without the row of the setting there is no log either', async () => {
  await people(1);
  await withoutSetting(db, 'traffic_log', async () => {
    expect(await send([{ user_id: 1, u: 1, d: 2 }])).toBe(ok);
  });
  expect(await booked()).toEqual(['1 1 2 3 3']);
  expect(await hours()).toEqual([]);
});

test('customers whom a report names by their numbers are not looked for one by one', async () => {
  await people(300);
  const sent: string[] = [];
  const on = program({ on: watched(database, { sent: (what) => void sent.push(what) }) });
  const entries = Array.from({ length: 300 }, (_, at) => ({
    user_id: at % 2 === 0 ? at + 1 : `${at + 1}`,
    u: 1,
    d: 1,
  }));
  expect(await send(entries, 1, on)).toBe(ok);
  expect((await booked()).every((row) => row.endsWith(' 1 1 2 2'))).toBe(true);
  expect(sent.filter((what) => what === 'Select user')).toEqual([]);
  // and a name that only the database understands is looked for once, however often it is there
  await send([...['2abc', '2abc'].map((user_id) => ({ user_id, u: 1, d: 1 })), { user_id: 0, u: 1, d: 1 }], 1, on);
  expect((await booked())[1]).toBe('2 3 3 6 6');
  expect(sent.filter((what) => what === 'Select user')).toHaveLength(1);
});

test('a customer with a number that a float cannot hold is billed, and not the neighbour', async () => {
  await people(2);
  for (const [id, large] of [
    ['1', 9007199254740993n],
    ['2', 9007199254740992n],
  ] as const) {
    await db.updateTable('user').set({ id: large }).where('id', '=', id).execute();
  }
  const key = encodeURIComponent('the node key of the tests');
  const answer = await panel.app.request(`/mod_mu/users/traffic?key=${key}&node_id=1`, {
    method: 'POST',
    headers: { host: 'panel.example.com' },
    body: '{"data":[{"user_id":9007199254740993,"u":5,"d":6},{"user_id":true,"u":1,"d":1}]}',
  });
  expect(answer.status).toBe(200);
  expect(await booked()).toEqual(['9007199254740992 0 0 0 0', '9007199254740993 5 6 11 11']);
});

test('the customer true is the one with the number 1, as in the old panel', async () => {
  await people(2);
  expect(await send([{ user_id: true, u: 5, d: 6 }])).toBe(ok);
  expect(await booked()).toEqual(['1 5 6 11 11', '2 0 0 0 0']);
});

test('a day that is new is written once, and one that is there is locked and changed', async () => {
  await people(1);
  const sent: string[] = [];
  const on = program({ on: watched(database, { sent: (what) => void sent.push(what) }) });
  const counts: number[] = [];
  for (const d of [1, 2]) {
    sent.length = 0;
    expect(await send([{ user_id: 1, u: 1, d }], 1, on)).toBe(ok);
    // those that lock and change many rows at once are written as SQL
    counts.push(sent.filter((what) => what.startsWith('Raw')).length);
  }
  // the customers are locked and changed each time
  expect(counts).toEqual([2, 4]);
  expect((await hours()).map(({ usage }) => usage)).toEqual([at20(5)]);
});
