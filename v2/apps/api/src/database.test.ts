import { single } from '@panel/contract';
import { openDatabase, sql, type Database } from '@panel/db';
import { testDatabase } from '@panel/db/testing';
import { afterAll, expect, test } from 'vitest';
import { z } from 'zod';
import type { Feature } from './routing/feature.ts';
import { defineRoute, type Call } from './routing/route.ts';
import { testApp } from './testing/harness.ts';

const { database, options } = await testDatabase();
const dead = openDatabase({ ...options, server: { host: '127.0.0.1', port: 1 } });
afterAll(() => dead.close());

const work: { count: (call: Call) => Promise<number> } = { count: () => Promise.resolve(0) };
const feature: Feature = {
  name: 'counting',
  routes: [
    defineRoute(
      {
        method: 'get',
        path: '/api/v1/count',
        access: 'public',
        summary: 'How many settings there are about payments',
        answers: { 200: { description: 'The number', schema: single(z.int()) } },
      },
      async (call) => ({ status: 200, body: { data: await work.count(call) } }),
    ),
  ],
  raw: [
    {
      prefix: '/mod_mu',
      guardedBy: 'nothing, in a test',
      bodyLimit: 1,
      routes: [
        {
          method: 'get',
          path: '/count',
          handle: async ({ db }) => {
            const rows = await db.selectFrom('config').select('item').where('class', '=', 'billing').execute();
            return { status: 200, headers: [], body: String(rows.length) };
          },
        },
      ],
      otherwise: () => ({ status: 404, headers: [], body: '' }),
      failure: () => ({ status: 500, headers: [], body: 'broken' }),
    },
  ],
};
const countSettings = async ({ db }: Call): Promise<number> =>
  (await db.selectFrom('config').select('item').where('class', '=', 'billing').execute()).length;

test('a handler asks the database, with one unit for each request', async () => {
  const units: unknown[] = [];
  const counted: Partial<Database> = {
    unit: (how) => {
      const unit = database.unit(how);
      units.push(unit);
      return unit;
    },
  };
  const { app } = testApp({ features: [feature], database: counted });
  work.count = async (call) => (await countSettings(call)) + (await countSettings(call));
  for (const path of ['/api/v1/count', '/api/v1/count', '/mod_mu/count']) {
    const response = await app.request(path);
    expect(response.status).toBe(200);
    expect(await response.text()).toMatch(/^4$|"data":8/);
  }
  expect(new Set(units).size).toBe(3);
});

test('a database that is away is a 503 that can be tried again, and a wrong statement a 500', async () => {
  const away = testApp({ features: [feature], database: dead });
  work.count = countSettings;
  const response = await away.app.request('/api/v1/count');
  expect([response.status, response.headers.get('retry-after')]).toEqual([503, '5']);
  expect(await response.json()).toMatchObject({ code: 'unavailable' });
  expect(away.logged()).toContain('ECONNREFUSED');
  expect(await (await away.app.request('/mod_mu/count')).text()).toBe('broken');

  const wrong = testApp({ features: [feature], database });
  work.count = async ({ db }) => (await sql`SELECT nothing FROM config`.execute(db)).rows.length;
  expect((await wrong.app.request('/api/v1/count')).status).toBe(500);
});
