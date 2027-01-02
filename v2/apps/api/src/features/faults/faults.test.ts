import { faultList } from '@panel/contract';
import { openDatabase } from '@panel/db';
import { testDatabase } from '@panel/db/testing';
import { beforeAll, describe, expect, test } from 'vitest';
import type { Principal } from '../../access/principal.ts';
import { testApp } from '../../testing/harness.ts';
import { problemOf } from '../../testing/visitor.ts';
import { faults } from './index.ts';

// How faults begin and end is tested in apps/worker. Here is what the page gets of them, and who gets it.

const callers: Readonly<Record<string, Principal>> = {
  nodes: { id: 'agent:1', grants: { nodes: 'read' } },
  probes: { id: 'agent:2', grants: { probes: 'read' } },
  customer: { id: 'customer:2', grants: {}, customer: { id: 2 } },
  banned: { id: 'customer:1', grants: 'full', customer: { id: 1 }, banned: true },
};
const { database, options } = await testDatabase();
const db = database.unit({ newest: true });
const panel = testApp({ features: [faults], callers, database });
/** 20:00 in the zone of the configuration. */
const now = panel.clock.now().getTime() / 1000;

const ask = (query = '', as = 'nodes'): Promise<Response> =>
  Promise.resolve(
    panel.app.request(`/api/v1/admin/health/faults${query}`, { headers: { authorization: `Bearer ${as}` } }),
  );
async function read(query = '') {
  const response = await ask(query);
  expect(response.status).toBe(200);
  return faultList.parse(await response.json());
}

const fault = (id: number, more: object = {}) => ({
  ...{ id: BigInt(id), place: 'node' as const, subject: `node:${id}`, subject_name: `节点 ${id}` },
  ...{ open_name: `node/node:${id}`, detail: '{}', began_at: now - 600 + id, opened_at: now - 570 },
  ...more,
});
const ended = (id: number, secondsAgo: number, more: object = {}) =>
  fault(id, { open_name: null, ended_at: now - secondsAgo, end_reason: 'over', ...more });

beforeAll(async () => {
  await db.deleteFrom('config').where('item', '=', 'telegram_token').execute();
  await db.insertInto('config').values({ item: 'telegram_token', value: 'a-key-of-the-bot', class: 'im' }).execute();
  await db
    .insertInto('health_watcher')
    .values({ id: 1, name: '上海 <b>', in_china: 1, key_hash: 'f'.repeat(64), heard_at: now })
    .execute();
  await db
    .insertInto('health_message')
    .values([
      { id: 1n, kind: 'begin', body: 'the words of a message', created_at: now - 570, sent_at: now - 569 },
      { id: 2n, kind: 'begin', body: 'the words of a message', created_at: now - 570 },
    ])
    .execute();
  const detail = { entries: ['192.0.2.1'], watchers: [1, 9], reached: 'name', works: true };
  await db
    .insertInto('health_fault')
    .values([
      fault(1, { place: 'china', open_name: 'china/node:1', detail: JSON.stringify(detail), message_id: 1n }),
      fault(2, { place: 'entry', subject: 'entry:192.0.2.1', open_name: 'entry/entry:192.0.2.1' }),
      fault(3, {
        place: 'watcher',
        subject: 'watcher:1',
        open_name: 'watcher/watcher:1',
        detail: '{"trouble":"silent"}',
      }),
      fault(4, { place: 'panel', subject: 'panel', subject_name: '', open_name: 'panel/panel', message_id: 2n }),
      ended(5, 300),
      ended(6, 300, { end_reason: 'taken_in', taken_in_by: 2n }),
      ended(7, 200, { end_reason: 'hidden', message_id: 99n }),
      ended(8, 400),
    ])
    .execute();
  await db
    .insertInto('health_fault_node')
    .values([
      { fault_id: 1n, node_id: 1n, node_name: '节点 1' },
      { fault_id: 2n, node_id: 11n, node_name: '节点 11' },
      { fault_id: 2n, node_id: 1n, node_name: '节点 1' },
    ])
    .execute();
  await db
    .insertInto('health_mute')
    .values([
      { subject: 'node:1', begins_at: now - 60, ends_at: now + 3600 },
      { subject: 'watcher:1', begins_at: now - 7200, ends_at: now - 3600 },
    ])
    .execute();
});

test('what is broken now comes all at once, the newest first, with everything that is known about it', async () => {
  const { data, meta } = await read();
  expect(data.map(({ id }) => id)).toEqual([4, 3, 2, 1]);
  expect(meta).toMatchObject({ total: 4, next_cursor: null });
  const [panelAway, silent, entry, china] = data;
  expect(china).toEqual({
    id: 1,
    place: 'china',
    subject: { kind: 'node', id: 1, name: '节点 1' },
    unstable: false,
    began: '2026-01-31T19:50:01+08:00',
    certain: '2026-01-31T19:50:30+08:00',
    ended: null,
    end_reason: null,
    taken_in_by: null,
    affected: [{ id: 1, name: '节点 1' }],
    evidence: {
      reached: 'name',
      entries: ['192.0.2.1'],
      watchers: [
        { id: 1, name: '上海 <b>' },
        { id: 9, name: null },
      ],
      works_elsewhere: true,
      trouble: null,
    },
    told: 'sent',
    muted_until: '2026-01-31T21:00:00+08:00',
  });
  expect(entry).toMatchObject({
    subject: { kind: 'entry', id: null },
    affected: [{ id: 1 }, { id: 11 }],
    told: 'no',
    muted_until: null,
  });
  expect(silent).toMatchObject({
    subject: { kind: 'watcher', id: 1 },
    evidence: { trouble: 'silent' },
    muted_until: null,
  });
  expect(panelAway).toMatchObject({ subject: { kind: 'panel', id: null, name: '' }, told: 'waiting' });
});

test('what was broken comes by page, from the one that ended last, and none twice', async () => {
  const all = await read('?state=ended');
  expect(all.data.map(({ id }) => id)).toEqual([7, 6, 5, 8]);
  expect(all.meta).toMatchObject({ total: 4, next_cursor: null });
  expect(all.data[0]).toMatchObject({ end_reason: 'hidden', ended: '2026-01-31T19:56:40+08:00', told: 'sent' });
  expect(all.data[1]).toMatchObject({ end_reason: 'taken_in', taken_in_by: 2, muted_until: null });

  const pages: number[][] = [];
  let next = '';
  do {
    const { data, meta } = await read(`?state=ended&limit=2${next}`);
    pages.push(data.map(({ id }) => id));
    expect(meta.total).toBe(4);
    next = meta.next_cursor === null ? '' : `&cursor=${meta.next_cursor}`;
  } while (next !== '');
  expect(pages).toEqual([
    [7, 6],
    [5, 8],
  ]);
});

test('it says whether anybody is looking, because nothing found by nobody is no good news', async () => {
  expect((await read()).meta).toMatchObject({ last_look: null, is_looking: false });
  const looked = async (secondsAgo: number) => {
    await db
      .replaceInto('health_round')
      .values({ id: 1, round_at: now - secondsAgo })
      .execute();
    return (await read()).meta;
  };
  expect(await looked(15)).toMatchObject({ last_look: '2026-01-31T19:59:45+08:00', is_looking: true });
  expect((await looked(60)).is_looking).toBe(false);
  // the clock was set back, and the worker has not looked since
  expect((await looked(-3600)).is_looking).toBe(false);
});

describe('it says when nobody is told, so that the page can show it', () => {
  const bot = '123456789:made-up-token-of-the-tests_AAAAAAAAAAAA';
  const group = '-1001234567890';
  const set = async (settings: Readonly<Record<string, string>>) => {
    const names = ['telegram_token', 'telegram_operator_chat', 'telegram_chatid'];
    await db.deleteFrom('config').where('item', 'in', names).execute();
    for (const [item, value] of Object.entries(settings)) {
      await db.insertInto('config').values({ item, value, class: 'im' }).execute();
    }
    return (await read()).meta;
  };

  test.each<[string, Readonly<Record<string, string>>, string[]]>([
    ['the chat is missing', { telegram_token: bot }, ['telegram_operator_chat']],
    ['the chat is empty', { telegram_token: bot, telegram_operator_chat: '' }, ['telegram_operator_chat']],
    ['the chat is no number', { telegram_token: bot, telegram_operator_chat: 'us' }, ['telegram_operator_chat']],
    [
      'only the group of the customers is set',
      { telegram_token: bot, telegram_operator_chat: '', telegram_chatid: group },
      ['telegram_operator_chat'],
    ],
    [
      'the chat is the group of the customers',
      { telegram_token: bot, telegram_operator_chat: group, telegram_chatid: group },
      ['telegram_operator_chat'],
    ],
    [
      'the group of the customers is a name, which could be the same chat',
      { telegram_token: bot, telegram_operator_chat: group, telegram_chatid: '@our_customers' },
      ['telegram_chatid'],
    ],
    ['the bot is missing', { telegram_operator_chat: group }, ['telegram_token']],
    ['nothing is set', {}, ['telegram_token', 'telegram_operator_chat']],
  ])('%s', async (_, settings, toMend) => {
    expect(await set(settings)).toMatchObject({ is_anybody_told: false, settings_to_mend: toMend });
  });

  test('and that somebody is, when both are set', async () => {
    const meta = await set({ telegram_token: bot, telegram_operator_chat: group });
    expect(meta).toMatchObject({ is_anybody_told: true, settings_to_mend: [] });
    expect(JSON.stringify(await read())).not.toContain('made-up-token');
  });
});

test('it says when nobody who falls silent would be noticed, because the worker looks too seldom', async () => {
  const deafFor = async (seconds: number) => {
    const row = { id: 1, round_at: now - 5, deaf_since: seconds === 0 ? 0 : now - seconds };
    await db.replaceInto('health_round').values(row).execute();
    return (await read()).meta;
  };
  expect(await deafFor(0)).toMatchObject({ is_looking: true, notices_silence: true });
  // after every start it takes three minutes
  expect(await deafFor(299)).toMatchObject({ notices_silence: true });
  expect(await deafFor(300)).toMatchObject({ is_looking: true, notices_silence: false });
});

test('a fault about all watchers, or those in China, says so', async () => {
  const off = (id: number, which: string) =>
    fault(id, {
      ...{ place: 'watcher', subject_name: '' },
      subject: `watchers:${which}`,
      open_name: `watcher/watchers:${which}`,
    });
  await db
    .insertInto('health_fault')
    .values([off(20, 'all'), off(21, 'china')])
    .execute();
  const { data } = await read();
  await db.deleteFrom('health_fault').where('id', 'in', ['20', '21']).execute();
  expect(data.slice(0, 2).map(({ subject }) => subject)).toEqual([
    { kind: 'watchers_in_china', id: null, name: '' },
    { kind: 'all_watchers', id: null, name: '' },
  ]);
});

test('nothing secret is in it: no key of the bot or of a watcher, and not the words of a message', async () => {
  const text = JSON.stringify([await read(), await read('?state=ended')]);
  for (const secret of ['a-key-of-the-bot', 'ffffffff', 'the words of a message']) expect(text).not.toContain(secret);
});

test('details that cannot be read cost only the details', async () => {
  await db.updateTable('health_fault').set({ detail: '{"reached":"the moon"}' }).where('id', '=', '2').execute();
  const { data } = await read();
  expect(data[2]).toMatchObject({ id: 2, evidence: { reached: null, entries: [], works_elsewhere: null } });
});

test.each([
  '?state=all',
  '?limit=10',
  '?cursor=1-1',
  '?state=ended&limit=0',
  '?state=ended&limit=101',
  '?state=ended&limit=1e1',
  '?state=ended&cursor=x',
  '?state=ended&cursor=1-1%20OR%201',
  '?state=ended&state=open',
  '?status=open',
])('a question that makes no sense is refused: %s', async (query) => {
  expect(await problemOf(await ask(query))).toBe('422 validation_failed');
});

test('who may ask, and what happens without a database', async () => {
  expect(await problemOf(await ask('', 'nodes'))).toBe('200');
  expect(await problemOf(await ask('', 'probes'))).toBe('403 insufficient_scope');
  expect(await problemOf(await ask('', 'customer'))).toBe('403 insufficient_scope');
  expect(await problemOf(await ask('', 'banned'))).toBe('403 account_banned');
  expect(await problemOf(await ask('', 'nobody'))).toBe('401 not_signed_in');
  const nowhere = openDatabase({ ...options, server: { host: '127.0.0.1', port: 1 } });
  try {
    const away = testApp({ features: [faults], callers, database: nowhere });
    const response = await away.app.request('/api/v1/admin/health/faults', {
      headers: { authorization: 'Bearer nodes' },
    });
    expect(await problemOf(response)).toBe('503 unavailable');
  } finally {
    await nowhere.close();
  }
});
