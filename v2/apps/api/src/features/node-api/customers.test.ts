import { openDatabase, sql, type Database } from '@panel/db';
import { relayTo, testDatabase } from '@panel/db/testing';
import { afterAll, beforeEach, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { createHttpServer, listen, stop } from '../../server.ts';
import { watched, withoutSetting } from '../../testing/database.ts';
import { fetchFrom, testApp, testConfig, testRedis } from '../../testing/harness.ts';
import { customerLists } from './customer-lists.ts';
import { nodeApi } from './index.ts';
import type { NodeRow } from './node.ts';

const { database, options } = await testDatabase();
const redis = await testRedis();
const dead = openDatabase({ ...options, server: { host: '127.0.0.1', port: 1 } });
afterAll(() => dead.close());

const config = testConfig({ PANEL_NODE_KEY: 'the-node-key-of-the-tests' });
const db = database.unit();
// 20:00 in Shanghai on 31 January 2026
const panel = testApp({ features: [nodeApi], config, redis, database });
const now = panel.clock.now().getTime() / 1000;

const set = (item: string, value: string): Promise<unknown> =>
  db.updateTable('config').set({ value }).where('item', '=', item).execute();

interface Person {
  readonly class?: number;
  readonly class_expire?: string;
  readonly node_group?: number;
  readonly is_admin?: number;
  readonly is_banned?: number;
  readonly u?: bigint;
  readonly d?: bigint;
  readonly transfer_enable?: bigint;
  readonly node_speedlimit?: number;
  readonly node_iplimit?: number;
}
const person = (id: number, more: Person = {}) => ({
  id: BigInt(id),
  email: `${id}@example.com`,
  pass: 'p',
  passwd: `passwd-${id}`,
  uuid: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`,
  api_token: `token-${id}`,
  method: 'aes-128-gcm',
  port: 10_000 + id,
  class: 1,
  class_expire: '2026-01-31 20:00:01',
  transfer_enable: 100n,
  ...more,
});
const people = (...rows: ReturnType<typeof person>[]): Promise<unknown> => db.insertInto('user').values(rows).execute();
const node = (sort: number, more: Record<string, string | number | bigint> = {}): Promise<unknown> =>
  db
    .insertInto('node')
    .values({ id: 1n, name: 'one', password: 'one', sort, ...more })
    .execute();
const seen = (user: number, ip: string, secondsAgo = 30): Promise<unknown> =>
  db
    .insertInto('online_log')
    .values({ user_id: BigInt(user), ip, node_id: 5, first_time: 1, last_time: now - secondsAgo })
    .execute();

beforeEach(async () => {
  for (const table of ['user', 'node', 'online_log'] as const) await db.deleteFrom(table).execute();
  await set('keep_connect', '0');
  await set('iplimit_ignore_ips', '[]');
  // guard.test.ts is about the limits
  await set('enable_rate_limit', '0');
});

const send = (id = '1', headers: Record<string, string> = {}, on = panel): Promise<Response> =>
  Promise.resolve(
    on.app.request(`/mod_mu/users?key=the-node-key-of-the-tests&node_id=${id}`, {
      headers: { host: 'panel.example.com', ...headers },
    }),
  );
const answer = z.object({
  ret: z.literal(1),
  data: z.array(z.object({ id: z.int(), node_speedlimit: z.int(), passwd: z.string().optional() })),
});
const list = async () => answer.parse(await (await send()).json()).data;
const ids = async (): Promise<number[]> => (await list()).map(({ id }) => id);
const heartbeat = async (): Promise<number | undefined> =>
  (await db.selectFrom('node').select('node_heartbeat').executeTakeFirst())?.node_heartbeat;

test('a node serves its class and its group until they expire, and administrators always', async () => {
  await node(11, { node_class: 2, node_group: 3 });
  const right = { class: 2, node_group: 3 };
  await people(
    person(9, right),
    person(1, { ...right, class: 3 }),
    person(2, { ...right, class: 1 }),
    person(3, { ...right, node_group: 0 }),
    person(4, { ...right, class_expire: '2026-01-31 20:00:00' }),
    person(5, { ...right, is_banned: 1 }),
    person(6, { class: 0, class_expire: '2000-01-01 00:00:00', is_banned: 1, is_admin: 1 }),
    person(7, right),
  );
  expect(await ids()).toEqual([1, 6, 7, 9]);
  await db.updateTable('node').set({ node_group: 0 }).execute();
  expect(await ids()).toEqual([1, 3, 6, 7, 9]);
});

test('without traffic a customer is left out, or slowed down when the settings say so', async () => {
  const largest = 2n ** 63n - 1n;
  await node(11);
  await people(
    person(1, { u: 50n, d: 49n, node_speedlimit: 30 }),
    person(2, { u: 50n, d: 50n, node_speedlimit: 30 }),
    person(3, { u: largest, d: 1n, transfer_enable: largest }),
    person(4, { u: largest - 1n, transfer_enable: largest }),
  );
  expect(await ids()).toEqual([1, 4]);
  await withoutSetting(db, 'keep_connect', async () => {
    expect(await ids()).toEqual([1, 4]);
  });
  await set('keep_connect', '1');
  expect((await list()).map(({ node_speedlimit: speed }) => speed)).toEqual([30, 1, 1, 0]);
});

test('with more devices than allowed in the last 90 seconds a customer is left out', async () => {
  await node(11);
  await people(...[1, 2, 3, 4, 5].map((id) => person(id, { node_iplimit: id === 5 ? 0 : 1 })));
  await seen(1, '239.1.1.1');
  await seen(1, '239.1.1.2');
  await seen(2, '239.1.1.1');
  await seen(2, '239.1.2.1', 89);
  await seen(3, '239.1.1.1');
  await seen(3, '239.1.2.1', 90);
  await seen(4, '239.1.1.1');
  await seen(4, '239.9.9.9');
  await seen(5, '239.1.1.1');
  await seen(5, '239.1.2.1');
  expect(await ids()).toEqual([1, 3, 5]);
  await set('iplimit_ignore_ips', '["239.9.9.9"]');
  expect(await ids()).toEqual([1, 3, 4, 5]);
});

test('when the row of a setting is missing, no address of a relay is known, and every one is a device', async () => {
  await node(11);
  const others = ['239.2.2.2', '239.9.9.9', '239.200.1.1', '3fff:1::1', '3fff:2:3:4::5'];
  await people(...others.map((_, index) => person(index + 1, { node_iplimit: 1 })));
  for (const [index, ip] of others.entries()) {
    await seen(index + 1, '239.1.1.1');
    await seen(index + 1, ip);
  }
  await withoutSetting(db, 'iplimit_ignore_ips', async () => {
    expect(await ids()).toEqual([]);
  });
});

/** The usual limits stand in guard.ts, and count when somebody has deleted the rows of the settings. */
test('without other settings an address may ask 120 times in a minute, and all nodes together 1,200 times', async () => {
  await node(11);
  const on = testApp({
    features: [nodeApi],
    config: testConfig({ PANEL_NODE_KEY: 'the-node-key-of-the-tests', PANEL_TRUSTED_PROXIES: '127.0.0.1' }),
    redis,
    database,
  });
  const askFrom = async (address: number, times: number): Promise<number> => {
    const headers = { 'x-forwarded-for': `192.0.2.${address}` };
    const answers = await Promise.all(Array.from({ length: times }, () => send('1', headers, on)));
    return answers.filter(({ status }) => status === 200).length;
  };
  await set('enable_rate_limit', '1');
  await set('check_node_ip', '0');
  try {
    await withoutSetting(db, 'rate_limit_webapi_ip', () =>
      withoutSetting(db, 'rate_limit_webapi', async () => {
        expect(await askFrom(1, 121)).toBe(120);
        for (let address = 2; address <= 10; address++) expect(await askFrom(address, 120)).toBe(120);
        // the first address has none left, and now the key has none either
        expect(await askFrom(11, 1)).toBe(0);
      }),
    );
  } finally {
    await set('check_node_ip', '1');
  }
});

test.each([
  [0, '"method":"aes-128-gcm","port":10007,"passwd":"passwd-7"'],
  [2, '"passwd":"passwd-7","uuid":"00000000-0000-4000-8000-000000000007"'],
  [11, '"uuid":"00000000-0000-4000-8000-000000000007"'],
  [12, '"uuid":"00000000-0000-4000-8000-000000000007"'],
  [14, '"uuid":"00000000-0000-4000-8000-000000000007"'],
  [15, '"passwd":"passwd-7"'],
  [99, '"method":"aes-128-gcm","port":10007,"passwd":"passwd-7"'],
])('a node of the kind %i hears no more about a customer than it needs', async (sort, told) => {
  await node(sort);
  await people(person(7));
  expect(await (await send()).text()).toBe(`{"ret":1,"data":[{"id":7,"node_speedlimit":0,${told}}]}`);
});

test('Shadowsocks 2022: a node hears the key that is made from the password, and nothing else', async () => {
  await node(1, { custom_config: '{"method":"2022-blake3-aes-256-gcm"}' });
  await people(person(7));
  const [told = {}] = z
    .object({ data: z.array(z.record(z.string(), z.unknown())) })
    .parse(await (await send()).json()).data;
  expect(Object.keys(told)).toEqual(['id', 'node_speedlimit', 'passwd']);
  expect(atob(String(told['passwd']))).toHaveLength(32);
  // one name in the settings that PHP cannot give to an object spoils all of them, so the usual method counts
  await db
    .updateTable('node')
    .set({ custom_config: String.raw`{"\u0000a":1,"method":"2022-blake3-aes-256-gcm"}` })
    .execute();
  expect((await list()).map(({ passwd = '' }) => atob(passwd).length)).toEqual([16]);
});

test('Shadowsocks 2022: a wrong method fails only when it is needed', async () => {
  await node(1, { custom_config: '{"method":7}' });
  expect(await (await send()).text()).toBe('{"ret":1,"data":[]}');
  await people(person(7));
  expect((await send()).status).toBe(500);
  expect(await heartbeat()).toBe(now);
  // one that is not of this kind leaves everybody out
  await db.updateTable('node').set({ custom_config: '{"method":"aes-128-gcm"}' }).execute();
  expect(await ids()).toEqual([]);
  // and where none is named the usual one counts
  for (const settings of ['{}', '["method"]', '{"method":null}', '7', 'null']) {
    await db.updateTable('node').set({ custom_config: settings }).execute();
    expect([settings, (await list()).map(({ passwd = '' }) => atob(passwd).length)]).toEqual([settings, [16]]);
  }
});

test('a node that is hidden, or unknown, is told so and leaves no sign of life', async () => {
  await node(11, { type: 0, node_heartbeat: 5 });
  expect(await (await send()).text()).toBe('{"ret":0,"msg":"Node is not enabled."}');
  for (const id of ['2', '', '1.5', '%00']) {
    expect([id, await (await send(id)).text()]).toEqual([id, '{"ret":0,"msg":"Node not found."}']);
  }
  expect(await heartbeat()).toBe(5);
});

test('a node over its bandwidth is alive, and gets nobody', async () => {
  await node(11, { node_bandwidth: 2n ** 60n, node_bandwidth_limit: 2n ** 60n });
  await people(person(7));
  expect(await (await send()).text()).toBe('{"ret":0,"msg":"Node out of bandwidth."}');
  expect(await heartbeat()).toBe(now);
  await db
    .updateTable('node')
    .set({ node_bandwidth: 2n ** 60n - 1n })
    .execute();
  expect(await ids()).toEqual([7]);
});

test('what a node has already is not sent again, and it is alive all the same', async () => {
  await node(11);
  await people(person(7, { class_expire: '2026-01-31 20:00:02' }));
  const etag = (await send()).headers.get('etag') ?? '';
  panel.clock.advance(1000);
  const again = await send('1', { 'if-none-match': etag });
  expect([again.status, [...again.headers], await again.text()]).toEqual([304, [], '']);
  expect(await heartbeat()).toBe(now + 1);
  // the customer has expired a second later
  panel.clock.advance(1000);
  expect((await send('1', { 'if-none-match': etag })).status).toBe(200);
  panel.clock.advance(-2000);
});

test('a node that asks many times at the same moment gets the same answer each time', async () => {
  await node(11, { node_heartbeat: 5 });
  await people(...Array.from({ length: 200 }, (_, id) => person(id + 1)));
  let turn = 0;
  let waiting = true;
  const countTurns = (): void => {
    turn++;
    if (waiting) setImmediate(countTurns);
  };
  countTurns();
  const turns = new Set<number>();
  const answers = await Promise.all(
    Array.from({ length: 20 }, async () => {
      const response = await send();
      turns.add(turn);
      return [response.status, response.headers.get('etag'), await response.text()].join(' ');
    }),
  );
  waiting = false;
  expect(new Set(answers).size).toBe(1);
  // all are ready at once, but to send them all takes long, and others want to be answered too
  expect(turns.size).toBeGreaterThan(15);
  expect(answers[0]).toMatch(/^200 W\/"[0-9a-f]{16}" \{"ret":1,/);
  expect(await heartbeat()).toBe(now);
});

test('nodes that ask at the same moment each get their own list, as if they had asked alone', async () => {
  await db.deleteFrom('node').execute();
  const kinds = [
    ...[0, 2, 11, 12, 14, 15].map((sort) => ({ sort, custom_config: '{}' })),
    ...['2022-blake3-aes-128-gcm', '2022-blake3-aes-256-gcm', 'aes-128-gcm'].map((method) => ({
      sort: 1,
      custom_config: JSON.stringify({ method }),
    })),
  ];
  const nodes = kinds.flatMap((kind) =>
    [0, 1, 2].flatMap((node_class) => [0, 1, 2].map((node_group) => ({ ...kind, node_class, node_group }))),
  );
  await db
    .insertInto('node')
    .values(nodes.map((one, index) => ({ ...one, id: BigInt(index + 1), name: `${index}`, password: `${index}` })))
    .execute();
  await people(
    ...Array.from({ length: 27 }, (_, id) => person(id + 1, { class: id % 3, node_group: Math.floor(id / 3) % 3 })),
  );
  const textOf = async (_: unknown, index: number): Promise<string> => (await send(String(index + 1))).text();
  const alone: string[] = [];
  for (const [index, node] of nodes.entries()) alone.push(await textOf(node, index));
  expect(await Promise.all(nodes.map(textOf))).toEqual(alone);
  // six ways to tell about nine parts of the customers, and a method that can serve nobody
  expect(new Set(alone).size).toBe(6 * 9 + 1);
});

/** The panel with a database that says when it has given out the customers, and then waits. */
function stoppedAfterReading() {
  const has = Promise.withResolvers<undefined>();
  const goOn = Promise.withResolvers<undefined>();
  const readings: boolean[] = [];
  let alive = 0;
  const stopping = watched(database, {
    sent: (what, newest) => {
      if (what === 'Select user') readings.push(newest);
    },
    answered: async (what) => {
      if (what === 'Update node') alive++;
      if (what !== 'Select user') return;
      has.resolve(undefined);
      await goOn.promise;
    },
  });
  const on = testApp({ features: [nodeApi], config, redis, database: stopping });
  const release = (): void => {
    goOn.resolve(undefined);
  };
  /** Waits until so many nodes have shown that they are alive. Right after that they ask for their list. */
  const haveAsked = async (nodes: number): Promise<void> => {
    await expect.poll(() => alive).toBe(nodes);
    await turn();
  };
  return { on, hasRead: has.promise, goOn: release, readings, haveAsked };
}
const turn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

test('a change counts for the next request, also while the lists of others are being made', async () => {
  await node(11);
  await people(person(1), person(2));
  const { on, hasRead, goOn, readings, haveAsked } = stoppedAfterReading();
  const before = send('1', {}, on);
  await hasRead;
  await db.updateTable('user').set({ is_banned: 1 }).where('id', '=', '1').execute();
  const after = [send('1', {}, on), send('1', {}, on)];
  await haveAsked(3);
  goOn();
  const listed = async (response: Promise<Response>): Promise<number[]> =>
    answer.parse(await (await response).json()).data.map(({ id }) => id);
  expect(await listed(before)).toEqual([1, 2]);
  for (const response of after) expect(await listed(response)).toEqual([2]);
  // two readings for three requests, both from the server that is written to
  expect(readings).toEqual([true, true]);
});

test('a table that stays locked fails those who wait for it, and not those who ask later', async () => {
  await node(11);
  await people(person(1), person(2));
  const sent: string[] = [];
  const watching = watched(database, { sent: (what) => void sent.push(what) });
  const on = testApp({ features: [nodeApi], config, redis, database: watching });
  const count = (what: string): number => sent.filter((one) => one === what).length;
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    const [later] = await db.connection().execute(async (own) => {
      await sql`LOCK TABLES user WRITE`.execute(own);
      try {
        const got: Response[] = [];
        void send('1', {}, on).then((response) => got.push(response));
        await expect.poll(() => count('Select user')).toBe(1);
        const second = send('1', {}, on);
        await expect.poll(() => count('Update node')).toBe(2);
        await vi.advanceTimersByTimeAsync(10_000);
        await expect.poll(() => got.map(({ status }) => status)).toEqual([500]);
        expect(got[0]?.headers.get('content-type')).toBe('text/html; charset=UTF-8');
        expect(on.logged()).toContain('not done after 10 s');
        // the next reading does not wait for the first, which has not ended
        await expect.poll(() => count('Select user')).toBe(2);
        await own.updateTable('user').set({ is_banned: 1 }).where('id', '=', '1').execute();
        // it can only be answered once the table is free
        return [second] as const;
      } finally {
        await sql`UNLOCK TABLES`.execute(own);
      }
    });
    expect(answer.parse(await (await later).json()).data.map(({ id }) => id)).toEqual([2]);
  } finally {
    vi.useRealTimers();
  }
  const third = await send('1', {}, on);
  expect(answer.parse(await third.json()).data.map(({ id }) => id)).toEqual([2]);
  // the abandoned reading has had its answer too, and asked nothing more
  expect([count('Select user'), count('Select online_log')]).toEqual([3, 2]);
});

test('a reading that was abandoned before it asked for the customers does not ask for them any more', async () => {
  const goOn = Promise.withResolvers<undefined>();
  const sent: string[] = [];
  let configs = 0;
  const slow = watched(database, {
    sent: (what) => void sent.push(what),
    answered: async (what) => {
      if (what === 'Select config' && ++configs === 1) await goOn.promise;
    },
  });
  const { services } = testApp({ features: [nodeApi], config, redis, database: slow });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    const lost = expect(customerLists(services)).rejects.toThrow('not done after 10 s');
    await expect.poll(() => configs).toBe(1);
    await vi.advanceTimersByTimeAsync(10_000);
    await lost;
  } finally {
    vi.useRealTimers();
  }
  goOn.resolve(undefined);
  // whoever asks later gets a reading of their own
  await customerLists(services);
  expect(sent).toEqual(['Select config', 'Select config', 'Select user', 'Select online_log']);
});

/** A database that is free to give rows in any order, and does so wherever no order is asked for. */
const unordered: Database = {
  ...database,
  unit: (how) => {
    const free = new WeakSet();
    return database.unit(how).withPlugin({
      transformQuery: ({ node: query, queryId }) => {
        if (query.kind === 'SelectQueryNode' && query.orderBy === undefined) free.add(queryId);
        return query;
      },
      transformResult: ({ result, queryId }) =>
        Promise.resolve(free.has(queryId) ? { ...result, rows: result.rows.toReversed() } : result),
    });
  },
};

test('the customers come in the order of their ids, whatever the order of the database is', async () => {
  await node(11);
  await people(person(3), person(1), person(2));
  const on = testApp({ features: [nodeApi], config, redis, database: unordered });
  expect(answer.parse(await (await send('1', {}, on)).json()).data.map(({ id }) => id)).toEqual([1, 2, 3]);
});

test('readings that get no answer hold three connections at most, and the next one after them is right', async () => {
  await people(person(1), person(2));
  const relay = await relayTo(options.server);
  const between = openDatabase({ ...options, server: relay.address });
  const { services } = testApp({ features: [nodeApi], config, redis, database: between });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    relay.silenceAt('iplimit_ignore_ips', 6);
    const open: number[] = [];
    for (let round = 0; round < 6; round++) {
      const lost = expect(customerLists(services)).rejects.toThrow('not done after 10 s');
      await expect.poll(() => relay.silent, { timeout: 10_000 }).toBe(round + 1);
      await vi.advanceTimersByTimeAsync(10_000);
      await lost;
      open.push(relay.open);
    }
    // each of them ends with its question, after 20 seconds
    expect(Math.max(...open)).toBeLessThanOrEqual(3);
    await expect(customerLists(services)).resolves.toBeDefined();
  } finally {
    vi.useRealTimers();
    await between.close();
    await relay.close();
  }
});

test('nodes that are to hear the same share the bytes of the answer', async () => {
  await people(person(7));
  const one: NodeRow = {
    id: '1',
    type: 1,
    sort: 11,
    server: '',
    custom_config: '{}',
    node_class: 0,
    node_group: 0,
    node_speedlimit: 0,
    node_bandwidth: 0n,
    node_bandwidth_limit: 0n,
    traffic_rate: '1.00',
    is_dynamic_rate: 0,
    dynamic_rate_type: 0,
    dynamic_rate_config: '{}',
  };
  const lists = await customerLists(panel.services);
  const { body } = await lists.for(one);
  // what is not said to the other node, or makes no difference to what it hears
  const other = { ...one, id: '2', sort: 14, server: 'two.example.com', custom_config: '{"a":1}', node_speedlimit: 9 };
  expect((await lists.for(other)).body).toBe(body);
  expect((await lists.for({ ...one, node_class: 1 })).body).not.toBe(body);
  expect((await (await customerLists(panel.services)).for(one)).body).not.toBe(body);
});

test('a node that gives up while it waits is alive, and no list is written for it', async () => {
  await node(1, { custom_config: '{"method":7}' });
  await people(person(7));
  const { on, hasRead, goOn } = stoppedAfterReading();
  const server = createHttpServer(on.app, on.services);
  const port = await listen(server, { host: '127.0.0.1', port: 0 });
  try {
    const leaving = new AbortController();
    const path = '/mod_mu/users?key=the-node-key-of-the-tests&node_id=1';
    const given = fetchFrom(port, path, { headers: { host: 'panel.example.com' }, signal: leaving.signal });
    await hasRead;
    leaving.abort();
    await expect(given).rejects.toThrow();
    const connections = (): Promise<number> =>
      new Promise((resolve, reject) => {
        server.getConnections((error, count) => {
          if (error) reject(error);
          else resolve(count);
        });
      });
    await expect.poll(connections).toBe(0);
    await turn();
    goOn();
    await expect.poll(() => on.logged()).toContain('"status":');
  } finally {
    await stop(server);
  }
  // to write the list would have failed, because of the wrong method
  expect(on.logged()).toContain('"status":499');
  expect(on.logged()).not.toContain('"level":50');
  expect(await heartbeat()).toBe(now);
});

test('a database that is away, or fails halfway, gives the page for a failure, and the panel goes on afterwards', async () => {
  await node(11);
  await people(person(7));
  const alone = testApp({ features: [nodeApi], config, redis, database: dead });
  for (const path of ['nodes/1/info', 'nodes/1/tcp-probe', 'users', 'func/detect_rules']) {
    const response = await alone.app.request(`/mod_mu/${path}?key=the-node-key-of-the-tests&node_id=1`, {
      headers: { host: 'panel.example.com' },
    });
    expect([path, response.status, response.headers.get('etag')]).toEqual([path, 500, null]);
    const page = await response.text();
    expect(page).toMatch(/^<!DOCTYPE html>/i);
    // the name of the panel is in the database too
    expect(page).toContain('<title>500</title>');
  }

  await sql`RENAME TABLE online_log TO away`.execute(db);
  const failed = await send();
  expect([failed.status, failed.headers.get('etag')]).toEqual([500, null]);
  await sql`RENAME TABLE away TO online_log`.execute(db);
  expect(await ids()).toEqual([7]);
  for (const lines of [alone.logged(), panel.logged()]) expect(lines).not.toContain('the-node-key');
});
