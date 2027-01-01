import { testDatabase } from '@panel/db/testing';
import { beforeEach, describe, expect, test } from 'vitest';
import { testApp, testRedis } from '../../testing/harness.ts';
import { nodeApi } from './index.ts';

const { database } = await testDatabase();
const db = database.unit();
const redis = await testRedis();
const program = () => testApp({ features: [nodeApi], redis, database });
const panel = program();
const now = panel.clock.now().getTime() / 1000;

beforeEach(async () => {
  for (const table of ['node', 'online_log', 'detect_log', 'node_report'] as const)
    await db.deleteFrom(table).execute();
  await db
    .insertInto('node')
    .values([
      { id: 1n, name: 'one', password: '1' },
      { id: 2n, name: 'two', password: '2', type: 0 },
    ])
    .execute();
  panel.realTime.advance(60_000);
});

const send = async (what: string, body: string, node = '1', on = panel): Promise<string> => {
  const key = encodeURIComponent('the node key of the tests');
  const answer = await on.app.request(`/mod_mu/users/${what}?key=${key}&node_id=${encodeURIComponent(node)}`, {
    method: 'POST',
    headers: { host: 'panel.example.com' },
    body,
  });
  return `${answer.status} ${answer.status === 200 ? await answer.text() : ''}`.trim();
};
const report = (what: string, entries: readonly unknown[], node?: string, on?: typeof panel): Promise<string> =>
  send(what, JSON.stringify({ data: entries }), node, on);
const ok = '200 {"ret":1,"msg":"ok"}';

describe.each(['aliveip', 'detectlog'])('a report to %s', (what) => {
  test.each([
    '',
    'null',
    '[]',
    '{}',
    '{"data":null}',
    '{"data":{}}',
    '{"data":[',
    '"data"',
    '{"data":[]}x',
    String.raw`{"\u0000a":1,"data":[]}`,
  ])('is refused when it is %j, before the node is looked for', async (body) => {
    expect(await send(what, body, '9')).toBe('200 {"ret":0,"msg":"Invalid data."}');
  });

  test('needs a node that is there and not hidden', async () => {
    expect(await report(what, [], '9')).toBe('200 {"ret":0,"msg":"Node not found."}');
    expect(await report(what, [], '2')).toBe('200 {"ret":0,"msg":"Node is not enabled."}');
    expect(await report(what, [])).toBe(ok);
  });

  // the database takes 1abc for node 1, but not for a number that it writes
  test('fails when the id of the node is not quite a number', async () => {
    expect(await report(what, [{ ip: '192.0.2.1', user_id: 7, list_id: 1 }], '1abc')).toBe('500');
    expect(await db.selectFrom('online_log').select('id').execute()).toEqual([]);
    expect(await db.selectFrom('detect_log').select('id').execute()).toEqual([]);
  });
});

test('rules that were broken are written down together or not at all, so that none counts twice', async () => {
  const entries = Array.from({ length: 1500 }, () => ({ user_id: 7, list_id: 1 }));
  expect(await report('detectlog', [...entries, { user_id: -1, list_id: 1 }])).toBe('500');
  expect(await db.selectFrom('detect_log').select('id').execute()).toEqual([]);
});

test('an address that is known keeps its first time, and what is no address is left out', async () => {
  const known = { user_id: 7n, ip: '::ffff:192.0.2.1', node_id: 1, first_time: 1, last_time: 2 };
  await db.insertInto('online_log').values(known).execute();
  const ips = ['192.0.2.1', '2001:db8::1', '192.0.2.01', 'fe80::1%eth0', '', null, 12, ['192.0.2.9']];
  expect(
    await report(
      'aliveip',
      ips.map((ip) => ({ user_id: '7', ip })),
    ),
  ).toBe(ok);
  const rows = await db
    .selectFrom('online_log')
    .select(['user_id', 'ip', 'node_id', 'first_time', 'last_time'])
    .orderBy('id')
    .execute();
  expect(rows).toEqual([
    { ...known, user_id: '7', last_time: now },
    { user_id: '7', ip: '2001:db8::1', node_id: 1, first_time: now, last_time: now },
  ]);
  expect(await report('aliveip', [{ user_id: 7, ip: {} }])).toBe('500');
});

test('the same addresses reported many times at once are one row each', async () => {
  const entries = Array.from({ length: 200 }, (_, at) => ({ user_id: at + 1, ip: '192.0.2.1' }));
  const lists = [entries, entries.toReversed()];
  // programs of their own, because one would answer the same report only once
  const answers = await Promise.all(
    Array.from({ length: 5 }, program).flatMap((on) => lists.map((list) => report('aliveip', list, '1', on))),
  );
  expect(answers).toEqual(Array(10).fill(ok));
  expect(await db.selectFrom('online_log').select('id').execute()).toHaveLength(200);
});

test('addresses get their numbers in the order of the report, and one that is known uses up a number too', async () => {
  const ips = ['192.0.2.1', '192.0.2.2', '192.0.2.1', '192.0.2.3'];
  expect(
    await report(
      'aliveip',
      ips.map((ip) => ({ user_id: 7, ip })),
    ),
  ).toBe(ok);
  const rows = await db.selectFrom('online_log').select(['id', 'ip']).orderBy('id').execute();
  const first = Number(rows[0]?.id);
  expect(rows.map(({ id, ip }) => [Number(id) - first, ip])).toEqual([
    [0, '::ffff:192.0.2.1'],
    [1, '::ffff:192.0.2.2'],
    [3, '::ffff:192.0.2.3'],
  ]);
});

test('what a customer did is a row each, in the order of the report and with numbers that follow each other', async () => {
  const entries = Array.from({ length: 2500 }, (_, at) => ({ user_id: at, list_id: String(at % 3) }));
  expect(await report('detectlog', [...entries, null, 'x', { user_id: [1], list_id: {} }])).toBe(ok);
  const rows = await db.selectFrom('detect_log').selectAll().orderBy('id').execute();
  expect(rows).toHaveLength(2503);
  const first = Number(rows[0]?.id);
  expect(rows.map(({ id, user_id, list_id }) => [Number(id) - first, Number(user_id), Number(list_id)])).toEqual([
    ...entries.map((_, at) => [at, at, at % 3]),
    [2500, 0, 0],
    [2501, 0, 0],
    [2502, 1, 1],
  ]);
  expect(rows.every((row) => row.datetime === now && row.node_id === '1' && row.status === 0)).toBe(true);
});
