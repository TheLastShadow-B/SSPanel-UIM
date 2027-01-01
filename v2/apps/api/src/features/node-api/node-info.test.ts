import { testDatabase } from '@panel/db/testing';
import { expect, test } from 'vitest';
import { withoutSetting } from '../../testing/database.ts';
import { testApp, testRedis } from '../../testing/harness.ts';
import { nodeApi } from './index.ts';

const { database } = await testDatabase();
const db = database.unit();
const { app } = testApp({ features: [nodeApi], redis: await testRedis(), database });
const key = encodeURIComponent('the node key of the tests');
const send = (path: string): Promise<Response> =>
  Promise.resolve(app.request(`/mod_mu/${path}?key=${key}`, { headers: { host: 'panel.example.com' } }));

let nodes = 0;
const node = async (sort: number, settings: string): Promise<number> => {
  nodes++;
  await db
    .insertInto('node')
    .values({
      id: BigInt(nodes),
      name: 'x',
      password: String(nodes),
      sort,
      server: 'a/b.example.com',
      custom_config: settings,
    })
    .execute();
  return nodes;
};

test('a node hears its settings as they were written', async () => {
  const id = await node(11, '{"b":1.50,"7":9007199254740993,"a":{},"c":"/中"}');
  await db.updateTable('config').set({ value: 'Name / 名' }).where('item', '=', 'app_name').execute();
  const answer = await send(`nodes/${id}/info`);
  expect(answer.headers.get('content-type')).toBe('application/json');
  expect(answer.headers.get('etag')).toMatch(/^W\/"[0-9a-f]{16}"$/);
  expect(await answer.text()).toBe(
    String.raw`{"ret":1,"data":{"node_speedlimit":0,"sort":11,"server":"a\/b.example.com","custom_config":` +
      String.raw`{"b":1.5,"7":9007199254740993,"a":[],"c":"\/\u4e2d"},"type":"Name \/ \u540d","version":"2025.1.0"}}`,
  );
});

test.each([
  [11, '{"security":"reality"}', '{"security":"reality"}'],
  // the database takes nothing here that is no JSON, but anything that is
  [11, '7', '[]'],
  [11, '"text"', '[]'],
  [12, 'null', '{"enable_vless":"1"}'],
  [12, '["a"]', '{"0":"a","enable_vless":"1"}'],
  [12, '{"enable_vless":"0","security":"tls"}', '{"enable_vless":"1","security":"tls"}'],
  [12, '{"security":"reality"}', '{"security":"reality","enable_vless":"1","enable_reality":true}'],
  [
    12,
    '{"reality-opts":{"min_client_ver":null,"a":1},"security":"reality"}',
    '{"reality-opts":{"min_client_ver":"0.0.0","a":1},"security":"reality","enable_vless":"1","enable_reality":true}',
  ],
  [
    12,
    '{"security":"reality","reality-opts":["x"]}',
    '{"security":"reality","reality-opts":{"0":"x","min_client_ver":"0.0.0"},"enable_vless":"1","enable_reality":true}',
  ],
  [
    12,
    '{"security":"reality","reality-opts":{"min_client_ver":""}}',
    '{"security":"reality","reality-opts":{"min_client_ver":""},"enable_vless":"1","enable_reality":true}',
  ],
  [
    12,
    '{"security":"reality","reality-opts":"x"}',
    '{"security":"reality","reality-opts":"x","enable_vless":"1","enable_reality":true}',
  ],
])('kind %i with %s', async (sort, settings, told) => {
  const text = await (await send(`nodes/${await node(sort, settings)}/info`)).text();
  expect(text).toContain(`"custom_config":${told},"type":`);
});

test('a panel without a name of its own tells the usual one', async () => {
  const id = await node(11, '{}');
  await withoutSetting(db, 'app_name', async () => {
    expect(await (await send(`nodes/${id}/info`)).text()).toContain('"type":"SSPanel-UIM",');
  });
});

test('settings that JSON cannot hold are a failure, not half an answer', async () => {
  const answer = await send(`nodes/${await node(11, '[1e999]')}/info`);
  expect([answer.status, answer.headers.get('etag')]).toEqual([500, null]);
});

test('the rules come in the order of their numbers', async () => {
  expect(await (await send('func/detect_rules')).text()).toBe('{"ret":1,"data":[]}');
  const rule = { name: 'n', text: 't/', type: 1 };
  await db
    .insertInto('detect_list')
    .values([
      { ...rule, id: 9n, regex: String.raw`(^|\.)a` },
      { ...rule, id: 2n, regex: 'b' },
    ])
    .execute();
  expect(await (await send('func/detect_rules')).text()).toBe(
    String.raw`{"ret":1,"data":[{"id":2,"name":"n","text":"t\/","regex":"b","type":1},` +
      String.raw`{"id":9,"name":"n","text":"t\/","regex":"(^|\\.)a","type":1}]}`,
  );
});
