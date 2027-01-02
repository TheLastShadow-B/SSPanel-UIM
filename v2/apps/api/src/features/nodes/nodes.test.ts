import { nodeConnectivity, nodeList, nodeStatusList, singleNode } from '@panel/contract';
import { openDatabase, sql, type Unit } from '@panel/db';
import { testDatabase } from '@panel/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import type { Principal } from '../../access/principal.ts';
import { watched, whileLocked } from '../../testing/database.ts';
import { testApp } from '../../testing/harness.ts';
import { problemOf } from '../../testing/visitor.ts';
import { nodes } from './index.ts';

// `panel check nodes-api` compares every value with what it works out by itself. Here is what the answers look like, who
// gets them, and what they cost.

const callers: Readonly<Record<string, Principal>> = {
  nodes: { id: 'agent:1', grants: { nodes: 'read' } },
  probes: { id: 'agent:2', grants: { probes: 'read' } },
  customer: { id: 'customer:2', grants: {}, customer: { id: 2 } },
  banned: { id: 'customer:1', grants: 'full', customer: { id: 1 }, banned: true },
};

const { database, options } = await testDatabase();
const db = database.unit();
const sent: string[] = [];
const panel = testApp({ features: [nodes], callers, database: watched(database, { sent: (what) => sent.push(what) }) });
/** 20:00 in the zone of the configuration. */
const now = panel.clock.now().getTime() / 1000;

const ask = (path: string, as = path.endsWith('/connectivity') ? 'probes' : 'nodes'): Promise<Response> =>
  Promise.resolve(panel.app.request(`/api/v1/admin/nodes${path}`, { headers: { authorization: `Bearer ${as}` } }));
const json = async (path: string): Promise<unknown> => {
  const response = await ask(path);
  expect(response.status).toBe(200);
  return response.json();
};

const reading = { raw: 'green', status: 'green', success: 1, attempts: 1, latency_ms: 50.5, interval_seconds: 60 };
const states = JSON.stringify({ telecom: { ...reading, status: 'yellow' }, unicom: reading });
const results = JSON.stringify([{ target_id: 1, carrier: 'telecom', samples: [{ latency_ms: 300, error: null }] }]);
const round = (node_id: number, secondsAgo: number) => ({
  node_id,
  minute: Math.floor((now - secondsAgo) / 60),
  measured_at: now - secondsAgo,
  config_hash: 'x',
  results,
  states,
});

beforeAll(async () => {
  await db.deleteFrom('node').execute();
  await db.deleteFrom('tcp_probe_target').execute();
  await db
    .insertInto('node')
    .values([
      {
        id: 1n,
        name: '香港 01 <b>',
        server: 'one.example.com',
        password: 'a-password-of-a-node',
        sort: 12,
        node_class: 1,
        node_group: 2,
        node_speedlimit: 500,
        traffic_rate: '1.50',
        node_bandwidth: 7n,
        node_bandwidth_limit: 100n,
        bandwidthlimit_resetday: 1,
        node_heartbeat: now - 20,
        ipv4: '192.0.2.1',
        custom_config: '{"offset_port_user":"443","reality-opts":{"private_key":"a-key","short_ids":["ab"]}}',
      },
      { id: 2n, name: 'two', password: 'two', type: 0, country: 'JP', sort: 99 },
    ])
    .execute();
  await db
    .insertInto('tcp_probe_target')
    .values([
      { id: 1, carrier: 'telecom', label: 'a <i>label</i>', ip: '192.0.2.101', port: 443, group_id: 1 },
      { id: 2, carrier: 'unicom', label: 'another', ip: '192.0.2.102', port: 80, group_id: 1 },
    ])
    .execute();
  await db.insertInto('tcp_probe').values({ node_id: 1, enabled: 1 }).execute();
  await db.insertInto('tcp_probe_round').values(round(1, 30)).execute();
  await db
    .insertInto('online_log')
    .values([1, 2].map((host) => ({ user_id: 5n, ip: `3fff::${host}`, node_id: 1, first_time: 1, last_time: now - 9 })))
    .execute();
});
beforeEach(() => {
  sent.length = 0;
});
afterEach(() => {
  vi.useRealTimers();
});

const status = {
  id: 1,
  visible: true,
  status: { state: 'online', last_check_in: '2026-01-31T19:59:40+08:00', users_online: 1 },
  traffic: { used_bytes: 7 },
  carriers: {
    telecom: { state: 'slow', latency_ms: 50.5 },
    unicom: { state: 'ok', latency_ms: 50.5 },
    mobile: { state: 'not_tested', latency_ms: null },
  },
  problem: 'carrier_slow',
};
const row = {
  ...status,
  name: '香港 01 <b>',
  address: 'one.example.com',
  country: 'HK',
  country_source: 'recognised',
  protocol: 'vless',
  protocol_number: 12,
  level: 1,
  group: 2,
  speed_limit_mbps: 500,
  rate: { mode: 'fixed', value: 1.5, now: 1.5, dynamic: null },
  traffic: { used_bytes: 7, limit_bytes: 100, reset_day: 1 },
};

test('the list has every node, and says how many the filters have left out', async () => {
  const all = nodeList.parse(await json(''));
  expect(all.meta).toEqual({ total: 2, total_unfiltered: 2, next_cursor: null });
  expect(all.data[0]).toEqual(row);
  expect(all.data[1]).toMatchObject({
    status: { state: 'never', last_check_in: null, users_online: 0 },
    problem: null,
    country: 'JP',
    country_source: 'set',
    protocol: 'unknown',
    protocol_number: 99,
    speed_limit_mbps: null,
    traffic: { limit_bytes: null, reset_day: null },
  });
  for (const [filters, ids] of [
    ['?q=ONE.example', [1]],
    ['?q=%25', []],
    ['?status=problem&country=HK&level=1&group=2&visible=true&protocol=vless&q=%3Cb', [1]],
    ['?status=problem&country=JP', []],
    ['?visible=false', [2]],
  ] as const) {
    const { data, meta } = nodeList.parse(await json(`/${filters}`.slice(1)));
    expect([filters, data.map(({ id }) => id)]).toEqual([filters, ids]);
    expect(meta).toEqual({ total: ids.length, total_unfiltered: 2, next_cursor: null });
  }
});

test('the status has what changes, and nothing else', async () => {
  const { data, meta } = nodeStatusList.parse(await json('/status'));
  expect(meta).toEqual({ total: 2, next_cursor: null });
  expect(data[0]).toEqual(status);
  expect(data[1]).toMatchObject({ id: 2, visible: false, problem: null });
});

test('a node has its settings too, without what is secret', async () => {
  const text = JSON.stringify(singleNode.parse(await json('/1')));
  expect(JSON.parse(text)).toEqual({
    data: {
      ...row,
      config: { offset_port_user: '443', 'reality-opts': { private_key: { hidden: true }, short_ids: ['ab'] } },
      config_problem: null,
      resolved: { ipv4: '192.0.2.1', ipv6: null },
    },
  });
  expect(text).not.toContain('a-key');
  expect(text).not.toContain('a-password-of-a-node');
});

test('the connectivity has the last day of each carrier and target', async () => {
  const { data } = nodeConnectivity.parse(await json('/1/connectivity'));
  expect(data).toMatchObject({
    enabled: true,
    threshold_ms: 250,
    interval_seconds: 60,
    last_measured: '2026-01-31T19:59:30+08:00',
    from: '2026-01-30T20:15:00+08:00',
    to: '2026-01-31T20:00:00+08:00',
    troubles: [{ carrier: 'telecom', state: 'slow', from: '2026-01-31T19:59:00+08:00', to: null, is_end_known: false }],
  });
  const { telecom, unicom, mobile } = data.carriers;
  expect(telecom.cells[94]).toEqual({ state: 'slow', successes: 1, attempts: 1, coverage_percent: 7 });
  expect(telecom.cells[95]).toMatchObject({ state: 'slow', attempts: 0 });
  expect(telecom.targets[0]).toMatchObject({
    id: 1,
    label: 'a <i>label</i>',
    address: '192.0.2.101',
    port: 443,
    state: 'slow',
    latency_ms: 300,
    successes: 1,
    attempts: 1,
    availability_percent: 100,
  });
  // the last round did not measure this one yet
  expect(unicom.targets[0]).toMatchObject({ state: 'unknown', attempts: 0, availability_percent: null });
  expect(mobile).toMatchObject({ state: 'not_tested', targets: [] });
  // one that was never set up
  expect(nodeConnectivity.parse(await json('/2/connectivity')).data).toMatchObject({
    enabled: false,
    last_measured: null,
    carriers: { telecom: { state: 'not_tested' } },
    troubles: [],
  });
});

/** What the list and the history of the first node say while its last round holds this. */
async function withRound(stored: { states?: string; results?: string; measured_at?: number; minute?: number }) {
  const last = (now - 30) / 60;
  await db.updateTable('tcp_probe_round').set(stored).where('node_id', '=', 1).execute();
  try {
    const [inList] = nodeStatusList.parse(await json('/status')).data;
    const { data } = nodeConnectivity.parse(await json('/1/connectivity'));
    const { telecom, unicom } = data.carriers;
    for (const carrier of ['telecom', 'unicom', 'mobile'] as const) {
      const { state, latency_ms } = data.carriers[carrier];
      expect([carrier, { state, latency_ms }]).toEqual([carrier, inList?.carriers[carrier]]);
    }
    return {
      problem: inList?.problem,
      states: [telecom.state, unicom.state],
      targets: [...telecom.targets, ...unicom.targets].map(({ state, latency_ms }) => [state, latency_ms]),
      last: data.last_measured,
    };
  } finally {
    const before = { states, results, measured_at: now - 30, minute: Math.floor(last) };
    await db.updateTable('tcp_probe_round').set(before).where('node_id', '=', 1).execute();
  }
}

test('what cannot be read of a round costs only what it is about, and the log does not repeat it', async () => {
  const sample = (latency_ms: number) => ({ samples: [{ latency_ms, error: null }] });
  const both = [
    { target_id: 1, carrier: 'telecom', ...sample(20) },
    { target_id: 2, carrier: 'unicom', ...sample(30) },
  ];
  const all = { states: JSON.stringify({ telecom: reading, unicom: reading }), results: JSON.stringify(both) };
  const ok = ['ok', 'ok'];
  const unknown = ['unknown', null];
  expect(await withRound(all)).toMatchObject({
    problem: null,
    states: ok,
    targets: [
      ['ok', 20],
      ['ok', 30],
    ],
  });

  // JSON.parse repeats this text in its error
  expect((): unknown => JSON.parse('a secret')).toThrow('a secret');
  expect(await withRound({ ...all, results: 'a secret' })).toMatchObject({ states: ok, targets: [unknown, unknown] });
  expect(await withRound({ ...all, states: 'a secret' })).toEqual({
    problem: 'not_measured',
    states: ['unknown', 'unknown'],
    targets: [
      ['ok', 20],
      ['ok', 30],
    ],
    last: '2026-01-31T19:59:30+08:00',
  });
  for (const wrong of ['a secret', { ...reading, raw: 'a secret' }, { ...reading, success: 2 }, { latency_ms: -1 }]) {
    const own = typeof wrong === 'object' ? { ...reading, ...wrong } : wrong;
    const given = await withRound({ ...all, states: JSON.stringify({ telecom: own, unicom: reading }) });
    expect([wrong, given.states, given.problem]).toEqual([wrong, ['unknown', 'ok'], null]);
  }
  for (const wrong of ['a secret', { ...both[0], ...sample(-1) }, { ...both[0], samples: ['a secret'] }]) {
    const given = await withRound({ ...all, results: JSON.stringify([wrong, both[1]]) });
    expect([wrong, given.states, given.targets]).toEqual([wrong, ok, [unknown, ['ok', 30]]]);
  }
  expect(panel.logged()).toContain('cannot be read, or not all that they say');
  expect(panel.logged()).not.toContain('a secret');
});

test('a round that is stamped up to 30 seconds ahead counts everywhere, and a later one nowhere', async () => {
  const ahead = (seconds: number) => ({ measured_at: now + seconds, minute: Math.floor((now + seconds) / 60) });
  expect(await withRound(ahead(30))).toMatchObject({ states: ['slow', 'ok'], last: '2026-01-31T20:00:30+08:00' });
  const nothing = { problem: 'not_measured', states: ['unknown', 'unknown'], last: null };
  expect(await withRound(ahead(31))).toMatchObject(nothing);
  expect(await withRound(ahead(61))).toMatchObject(nothing);
});

test.each(['', '/status', '/1', '/1/connectivity'])(
  'who may ask for %j, and what happens without a database',
  async (path) => {
    const needed = path.endsWith('/connectivity') ? 'probes' : 'nodes';
    const other = needed === 'probes' ? 'nodes' : 'probes';
    expect(await problemOf(await ask(path, needed))).toBe('200');
    expect(await problemOf(await ask(path, other))).toBe('403 insufficient_scope');
    expect(await problemOf(await ask(path, 'customer'))).toBe('403 insufficient_scope');
    expect(await problemOf(await ask(path, 'banned'))).toBe('403 account_banned');
    expect(await problemOf(await ask(path, 'nobody'))).toBe('401 not_signed_in');

    const nowhere = openDatabase({ ...options, server: { host: '127.0.0.1', port: 1 } });
    try {
      const away = testApp({ features: [nodes], callers, database: nowhere });
      const headers = { authorization: `Bearer ${needed}` };
      const response = await away.app.request(`/api/v1/admin/nodes${path}`, { headers });
      expect(await problemOf(response)).toBe('503 unavailable');
    } finally {
      await nowhere.close();
    }
  },
);

const stopTime = (): unknown => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

test('pages that ask together get the same reading, each what it asked for, and hear when it takes too long', async () => {
  const times = (what: string): number => sent.filter((one) => one === what).length;
  await whileLocked(options, 'node', async ({ waiting, end }) => {
    const first = ask('/status');
    await expect.poll(waiting).toBe(1);
    const others = ['', '/status', '?visible=false', '/status'].map((path) => ask(path));
    expect(await problemOf(await ask('', 'probes'))).toBe('403 insufficient_scope');
    expect(times('Select node')).toBe(1);
    await end();
    expect(nodeStatusList.parse(await (await first).json()).data).toHaveLength(2);
    const [all, statuses, hidden] = await Promise.all(others);
    expect(nodeList.parse(await all?.json()).data[0]).toEqual(row);
    expect(nodeStatusList.parse(await statuses?.json()).data[0]).toEqual(status);
    expect(nodeList.parse(await hidden?.json()).data.map(({ id }) => id)).toEqual([2]);
    expect(times('Select node')).toBe(2);
  });

  await whileLocked(options, 'node', async ({ waiting }) => {
    stopTime();
    const late = [ask('/status'), ask('')];
    await expect.poll(waiting).toBe(1);
    await vi.advanceTimersByTimeAsync(10_000);
    for (const answer of await Promise.all(late)) {
      expect(answer.headers.get('retry-after')).toBe('5');
      expect(await problemOf(answer)).toBe('503 unavailable');
    }
  });
});

test('the days of two nodes are worked out at a time, and nobody waits for a turn without end', async () => {
  await whileLocked(options, 'tcp_probe_round', async ({ waiting, end }) => {
    stopTime();
    const days = Array.from({ length: 5 }, () => ask('/1/connectivity'));
    await expect.poll(waiting).toBe(2);
    await vi.advanceTimersByTimeAsync(10_000);
    const late = await Promise.all(days.slice(2));
    for (const answer of late) expect(await problemOf(answer)).toBe('503 unavailable');
    expect(await waiting()).toBe(2);
    await end();
    for (const answer of await Promise.all(days.slice(0, 2))) expect(await problemOf(answer)).toBe('200');
    expect(await problemOf(await ask('/1/connectivity'))).toBe('200');
  });
});

test('a node that is not there, and questions that make no sense', async () => {
  for (const path of ['/3', '/3/connectivity', '/0']) expect(await problemOf(await ask(path))).toBe('404 not_found');
  for (const path of [
    '/one',
    '/1e1/connectivity',
    '?level=x',
    '?status=gone',
    '?colour=red',
    '?q=a&q=b',
    // these take no questions, and say so
    '/status?status=offline',
    '/1?x=1',
  ]) {
    expect([path, await problemOf(await ask(path))]).toEqual([path, '422 validation_failed']);
  }
  expect(await problemOf(await ask('/1/connectivity?from=1', 'probes'))).toBe('422 validation_failed');
});

/** One connection, so that the database can say what it did for it. */
async function rowsRead(work: (db: Unit) => Promise<unknown>): Promise<number> {
  const alone = openDatabase({ ...options, maxConnections: 1 });
  try {
    const unit = alone.unit();
    await sql`FLUSH STATUS`.execute(unit);
    await work(unit);
    const { rows } = await sql<{ Value: string }>`SHOW SESSION STATUS LIKE 'Handler_read%'`.execute(unit);
    return rows.reduce((sum, { Value }) => sum + Number(Value), 0);
  } finally {
    await alone.close();
  }
}

test('more nodes and a week of measurements do not mean more statements, nor that the database reads all of it', async () => {
  const count = 25;
  const week = 7 * 1440;
  const ids = Array.from({ length: count }, (_, index) => 101 + index);
  await json('');
  const few = [...sent];
  await db
    .insertInto('node')
    .values(ids.map((id) => ({ id: BigInt(id), name: `n${id}`, password: `n${id}`, node_heartbeat: now })))
    .execute();
  await db
    .insertInto('tcp_probe')
    .values(ids.map((node_id) => ({ node_id, enabled: 1 })))
    .execute();
  // as after an import: the database does not know yet what is in the table, and must find the way all the same
  await sql`ALTER TABLE tcp_probe_round STATS_AUTO_RECALC = 0`.execute(db);
  // rows without results, because only how many there are matters here
  await sql`
    INSERT INTO tcp_probe_round (node_id, minute, measured_at, config_hash, results, states)
    SELECT node.id, ${now / 60} - week.seq, ${now} - 60 * week.seq, 'x', '[]', ${states}
    FROM node JOIN ${sql.raw(`seq_0_to_${week - 1}`)} AS week WHERE node.id > 100`.execute(db);
  await sql`
    INSERT INTO online_log (user_id, ip, node_id, first_time, last_time)
    SELECT 100 + seq, '3fff::1', 101 + seq % 25, 1, IF(seq < 100, ${now} - 5, 1) FROM seq_0_to_19999`.execute(db);

  sent.length = 0;
  const all = nodeList.parse(await json(''));
  expect([all.data.length, sent]).toEqual([count + 2, few]);
  expect(all.data.at(-1)).toMatchObject({ carriers: { telecom: { state: 'slow' } }, status: { users_online: 4 } });
  sent.length = 0;
  await json('/status');
  expect(sent).toEqual(few);
  expect(few).toHaveLength(4);

  const read = await rowsRead(async (unit) => {
    const own = testApp({ features: [nodes], callers, database: { ...database, unit: () => unit } });
    const response = await own.app.request('/api/v1/admin/nodes/status', {
      headers: { authorization: 'Bearer nodes' },
    });
    expect(response.status).toBe(200);
  });
  // there are 252,000 rounds and 20,000 lines of who was online
  expect(read).toBeLessThan(2000);
}, 120_000);

afterAll(() => {
  expect(panel.logged()).not.toMatch(/a-password-of-a-node|a-key/);
});
