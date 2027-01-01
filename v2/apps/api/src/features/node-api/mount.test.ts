import { basename } from 'node:path';
import { testDatabase } from '@panel/db/testing';
import { expect, test } from 'vitest';
import { withoutSetting } from '../../testing/database.ts';
import { testApp, testRedis } from '../../testing/harness.ts';
import { json } from './answer.ts';
import { nodeApi } from './index.ts';
import { nodeMount } from './mount.ts';

const { database } = await testDatabase();
const { app } = testApp({
  features: [
    {
      name: 'node-api',
      raw: [
        nodeMount([
          { method: 'get', path: '/things/{id}/info', handle: ({ params }) => json({ id: params['id'] ?? null }) },
          { method: 'post', path: '/things/{id}/info', handle: () => json('posted') },
          { method: 'post', path: '/reports', handle: async ({ body }) => json((await body()).length) },
          { method: 'get', path: '/query', handle: ({ query }) => json(String(query.get('node_id'))) },
        ]),
      ],
    },
  ],
  redis: await testRedis(),
  database,
});
const key = `key=${encodeURIComponent('the node key of the tests')}`;
const ask = async (method: string, path: string, on = app, body?: string): Promise<[number, string]> => {
  const headers = { host: 'panel.example.com' };
  const response = await on.request(path, { method, headers, ...(body !== undefined && { body }) });
  return [response.status, await response.text()];
};

test('a parameter is a number, and the query is read as PHP does', async () => {
  expect(await ask('GET', `/mod_mu/things/007/info?${key}`)).toEqual([200, '{"id":"007"}']);
  expect(await ask('GET', `/mod_mu/things/%31/info?${key}`)).toEqual([200, '{"id":"1"}']);
  expect(await ask('GET', `/mod_mu/query?${key}&node_id=1&node.id=2`)).toEqual([200, '"2"']);
});

test('what is not there is 404, and what is there for another method 405, with a key and without', async () => {
  for (const query of ['', `?${key}`]) {
    for (const [method, path, status] of [
      ['GET', '', 404],
      ['GET', '/nothing', 404],
      ['POST', '/nothing', 404],
      ['GET', '/things/abc/info', 404],
      ['PUT', '/things/abc/info', 404],
      ['GET', '/things/1a/info', 404],
      ['GET', '/things/a1/info', 404],
      ['GET', '/things//info', 404],
      ['GET', '/things/1/info/', 404],
      ['GET', '//things/1/info', 404],
      ['GET', '/THINGS/1/info', 404],
      ['GET', '/things/%zz/info', 404],
      ['PUT', '/things/1/info', 405],
      ['OPTIONS', '/things/1/info', 405],
      ['DELETE', '/things/%31/inf%6F', 405],
      ['GET', '/reports', 405],
      ['HEAD', '/reports', 405],
      // written in a way that no node uses: docs/differences.md
      ['GET', '/things%2F1/info', 404],
      ['HEAD', '/things%2F1/info', 404],
      ['POST', '/things%2F1/info', 404],
      ['PUT', '/things%2F1/info', 405],
    ] as const) {
      const [found] = await ask(method, `/mod_mu${path}${query}`);
      expect([method, path, found]).toEqual([method, path, status]);
    }
  }
});

test('the pages of 404 and 405 name the panel', async () => {
  await database.unit().updateTable('config').set({ value: '咖啡厅' }).where('item', '=', 'app_name').execute();
  expect((await ask('GET', '/mod_mu/nothing'))[1]).toContain('<title>404 - 咖啡厅</title>');
  expect((await ask('PUT', '/mod_mu/reports'))[1]).toContain('<title>405 - 咖啡厅</title>');
});

test('a panel without a name of its own is called by the usual one', async () => {
  await withoutSetting(database.unit(), 'app_name', async () => {
    expect((await ask('GET', '/mod_mu/nothing'))[1]).toContain('<title>404 - SSPanel-UIM</title>');
  });
});

test('a report may have 8 MiB, and no byte more', async () => {
  const most = 8 * 1024 * 1024;
  expect(await ask('POST', `/mod_mu/reports?${key}`, app, 'x'.repeat(most))).toEqual([200, String(most)]);
  expect((await ask('POST', `/mod_mu/reports?${key}`, app, 'x'.repeat(most + 1)))[0]).toBe(500);
});

test.each([
  ['GET', '/nodes/1/info'],
  ['GET', '/nodes/1/tcp-probe'],
  ['POST', '/nodes/1/tcp-probe'],
  ['GET', '/users'],
  ['POST', '/users/traffic'],
  ['POST', '/users/aliveip'],
  ['POST', '/users/detectlog'],
  ['GET', '/func/detect_rules'],
  ['GET', '/func/ping'],
])('nodes find %s %s, and nobody does without the key', async (method, path) => {
  const panel = testApp({ features: [nodeApi], database });
  expect(await ask(method, `/mod_mu${path}`, panel.app)).toEqual([401, '{"ret":0,"msg":"Invalid request."}']);
});

test('the feature is called like its folder, which is how the check of the description finds it', () => {
  expect(nodeApi.name).toBe(basename(import.meta.dirname));
});
