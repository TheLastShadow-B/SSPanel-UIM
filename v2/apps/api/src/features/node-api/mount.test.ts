import { testDatabase } from '@panel/db/testing';
import { expect, test } from 'vitest';
import { testApp, testRedis } from '../../testing/harness.ts';
import { json } from './answer.ts';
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
          { method: 'post', path: '/reports', handle: () => json('reported') },
          { method: 'get', path: '/query', handle: ({ query }) => json(String(query.get('node_id'))) },
        ]),
      ],
    },
  ],
  redis: await testRedis(),
  database,
});
const key = `key=${encodeURIComponent('the node key of the tests')}`;
const ask = async (method: string, path: string): Promise<[number, string]> => {
  const response = await app.request(path, { method, headers: { host: 'panel.example.com' } });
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
