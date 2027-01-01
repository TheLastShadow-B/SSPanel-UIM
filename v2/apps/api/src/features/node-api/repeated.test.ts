import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, test } from 'vitest';
import { watched } from '../../testing/database.ts';
import { ok, reportBench } from './fixture.ts';

const { db, database, program, send, begin, people, whileHeld } = await reportBench();

beforeEach(async () => {
  await begin(Array<string>(12).fill('1.00'));
  await people(2);
});

const lockCustomers = '%from user%for update%';
const traffic = [{ user_id: 1, u: 5, d: 6 }];
/** How often it was booked for the customer and for the nodes. */
const timesTraffic = async (): Promise<number> => {
  const { transfer_total: bytes } = await db
    .selectFrom('user')
    .select('transfer_total')
    .where('id', '=', '1')
    .executeTakeFirstOrThrow();
  const nodes = await db.selectFrom('node').select('node_bandwidth').execute();
  expect(nodes.reduce((sum, { node_bandwidth: more }) => sum + Number(more), 0)).toBe(Number(bytes));
  return Number(bytes) / 11;
};
const timesRules = async (): Promise<number> => (await db.selectFrom('detect_log').select('id').execute()).length;

describe.each([
  { what: 'traffic', entries: traffic, others: [{ user_id: 1, u: 6, d: 5 }], times: timesTraffic },
  {
    what: 'detectlog',
    entries: [{ user_id: 1, list_id: 1 }],
    others: [{ user_id: 1, list_id: 2 }],
    times: timesRules,
  },
])('the same report to $what', ({ what, entries, others, times }) => {
  test('counts once for 25 seconds from the first time on, however often it comes, and then again', async () => {
    const panel = program();
    const steps = [
      { later: 0, booked: 1 },
      { later: 20, booked: 1 },
      { later: 5, booked: 1 },
      { later: 1, booked: 2 },
      { later: 24, booked: 2 },
    ];
    for (const { later, booked } of steps) {
      panel.clock.advance(later * 1000);
      expect(await send(panel, what, entries)).toBe(ok);
      expect(await times()).toBe(booked);
    }
  });

  test('counts each time when the node sends one every 30 seconds', async () => {
    const panel = program();
    // so that the first one comes at the end of a second
    panel.clock.advance(999);
    for (let count = 1; count <= 3; count++) {
      expect(await send(panel, what, entries)).toBe(ok);
      expect(await times()).toBe(count);
      panel.clock.advance(30_000);
    }
  });

  test('counts once when the program was started anew in between', async () => {
    expect(await send(program(), what, entries)).toBe(ok);
    expect(await send(program(), what, entries)).toBe(ok);
    expect(await times()).toBe(1);
  });

  // the next version of the program reads what this one wrote, and may run beside it for a moment
  test('does not count when the table says that it was booked', async () => {
    const panel = program();
    await db
      .insertInto('node_report')
      .values({
        node_id: 1n,
        kind: what,
        body_hash: createHash('sha256')
          .update(JSON.stringify({ data: entries }))
          .digest('hex'),
        arrived_at: panel.clock.now().getTime() / 1000,
      })
      .execute();
    expect(await send(panel, what, entries)).toBe(ok);
    expect(await times()).toBe(0);
  });

  test('counts for each node that sends it, and only the last report of a node is known', async () => {
    const panel = program();
    for (const node of [1, 2, 1, 2]) expect(await send(panel, what, entries, { node })).toBe(ok);
    expect(await times()).toBe(2);
    for (const list of [others, entries]) expect(await send(panel, what, list)).toBe(ok);
    expect(await times()).toBe(4);
  });

  test('counts once when it failed the first time', async () => {
    let isBroken = true;
    const answered = (statement: string): void => {
      if (isBroken && statement === 'Update node_report') throw new Error('the database went away');
    };
    const panel = program({ on: watched(database, { answered }) });
    expect(await send(panel, what, entries)).toBe('500');
    expect(await times()).toBe(0);
    isBroken = false;
    for (let count = 0; count < 2; count++) expect(await send(panel, what, entries)).toBe(ok);
    expect(await times()).toBe(1);
  });
});

test.each([
  { bytes: 'other bytes', rules: [{ user_id: 1, list_id: 1 }] },
  { bytes: 'the same bytes', rules: traffic },
])('the last report of traffic and the last one of rules are both known, with $bytes', async ({ rules }) => {
  const panel = program();
  for (let count = 0; count < 2; count++) {
    expect(await send(panel, 'traffic', traffic)).toBe(ok);
    expect(await send(panel, 'detectlog', rules)).toBe(ok);
  }
  expect([await timesTraffic(), await timesRules()]).toEqual([1, 1]);
});

describe('while a report is being booked', () => {
  /** A program that counts how many reports it took to the database. */
  const counting = () => {
    const begun: string[] = [];
    const sent = (what: string): void => {
      if (what === 'Insert node_report') begun.push(what);
    };
    return { begun, panel: program({ on: watched(database, { sent }) }) };
  };

  test('the same one waits for its answer, in this program without a connection of its own', async () => {
    const { begun, panel } = counting();
    const elsewhere = counting();
    const { sent } = await whileHeld(async ({ trx, waiting }) => {
      await trx.selectFrom('user').select('id').where('id', '=', '1').forUpdate().execute();
      const first = send(panel, 'traffic', traffic);
      await waiting(1, lockCustomers);
      const again = [send(panel, 'traffic', traffic), send(panel, 'traffic', traffic)];
      const inOther = send(elsewhere.panel, 'traffic', traffic);
      await waiting(1, 'insert into `node_report`%');
      return { sent: [first, ...again, inOther] };
    });
    expect(await Promise.all(sent)).toEqual([ok, ok, ok, ok]);
    expect(await timesTraffic()).toBe(1);
    expect([begun, elsewhere.begun].map(({ length }) => length)).toEqual([1, 1]);
  });

  test('the same one takes its place when it fails', async () => {
    const { begun, panel } = counting();
    const { sent } = await whileHeld(async ({ trx, waiting, end }) => {
      await trx.selectFrom('user').select('id').where('id', '=', '1').forUpdate().execute();
      const first = send(panel, 'traffic', traffic);
      const [id = ''] = await waiting(1, lockCustomers);
      const again = [send(panel, 'traffic', traffic), send(panel, 'traffic', traffic)];
      await end(id);
      expect(await first).toBe('500');
      return { sent: again };
    });
    expect(await Promise.all(sent)).toEqual([ok, ok]);
    expect(await timesTraffic()).toBe(1);
    expect(begun).toHaveLength(2);
  });

  test('one with the same bytes that comes 30 seconds later is another one', async () => {
    const panel = program();
    const { sent } = await whileHeld(async ({ trx, waiting }) => {
      await trx.selectFrom('user').select('id').where('id', '=', '1').forUpdate().execute();
      const first = send(panel, 'traffic', traffic);
      await waiting(1, lockCustomers);
      panel.clock.advance(30_000);
      const next = send(panel, 'traffic', traffic);
      await waiting(1, 'insert into `node_report`%');
      return { sent: [first, next] };
    });
    expect(await Promise.all(sent)).toEqual([ok, ok]);
    expect(await timesTraffic()).toBe(2);
  });

  test('it counts when the node has hung up and sent it again', async () => {
    const panel = program();
    const node = new AbortController();
    const { sent } = await whileHeld(async ({ trx, waiting }) => {
      await trx.selectFrom('user').select('id').where('id', '=', '1').forUpdate().execute();
      const first = send(panel, 'traffic', traffic, { signal: node.signal });
      await waiting(1, lockCustomers);
      node.abort();
      return { sent: [first, send(panel, 'traffic', traffic)] };
    });
    expect((await Promise.all(sent))[1]).toBe(ok);
    expect(await timesTraffic()).toBe(1);
  });

  test('nothing is kept when nobody waits for the answer at the end', async () => {
    const panel = program();
    const node = new AbortController();
    const { sent } = await whileHeld(async ({ trx, waiting }) => {
      await trx.selectFrom('user').select('id').where('id', '=', '1').forUpdate().execute();
      const first = send(panel, 'traffic', traffic, { signal: node.signal });
      await waiting(1, lockCustomers);
      node.abort();
      return { sent: [first] };
    });
    expect(await Promise.all(sent)).toEqual(['499']);
    expect(await timesTraffic()).toBe(0);
    expect(panel.logged()).not.toContain('NobodyWaits');
    expect(await send(panel, 'traffic', traffic)).toBe(ok);
    expect(await timesTraffic()).toBe(1);
  });
});

test('two are booked at a time, the others wait without a connection, and those of nodes that hung up are dropped', async () => {
  const begun: string[] = [];
  const sent = (what: string): void => void begun.push(what);
  const panel = program({ on: watched(database, { sent }) });
  const node = new AbortController();
  const { answers } = await whileHeld(async ({ trx, waiting }) => {
    await trx.selectFrom('user').select('id').where('id', '=', '1').forUpdate().execute();
    const sending = Array.from({ length: 12 }, (_, at) =>
      send(panel, 'traffic', traffic, { node: at + 1, ...(at === 7 && { signal: node.signal }) }),
    );
    await waiting(2, lockCustomers);
    // everybody else is answered, although there are only ten connections
    const key = encodeURIComponent('the node key of the tests');
    const ping = async () =>
      panel.app.request(`/mod_mu/func/ping?key=${key}`, { headers: { host: 'panel.example.com' } });
    const pings = await Promise.all(Array.from({ length: 20 }, ping));
    expect(pings.map(({ status }) => status)).toEqual(Array(20).fill(200));
    expect(begun.filter((what) => what === 'Insert node_report')).toHaveLength(2);
    node.abort();
    return { answers: sending };
  });
  expect(await Promise.all(answers)).toEqual(Array.from({ length: 12 }, (_, at) => (at === 7 ? '499' : ok)));
  expect(await timesTraffic()).toBe(11);
  expect(begun.filter((what) => what === 'Insert node_report')).toHaveLength(11);
});
