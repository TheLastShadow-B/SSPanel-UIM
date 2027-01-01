import { health as answer } from '@panel/contract';
import { openDatabase } from '@panel/db';
import { relayTo, testDatabase } from '@panel/db/testing';
import { expect, test } from 'vitest';
import { testApp, testRedis, type TestOptions } from '../../testing/harness.ts';
import { health } from './index.ts';

const { options } = await testDatabase();
const redis = await testRedis();
const ask = async (options: Omit<TestOptions, 'features'>): Promise<unknown> => {
  const response = await testApp({ features: [health], ...options }).app.request('/api/v1/health');
  expect(response.status).toBe(200);
  return answer.strict().parse(await response.json()).data;
};

test('everything answers', async () => {
  expect(await ask({ redis })).toEqual({ up: true, database: true, redis: true });
});

test('the panel is up even when what it depends on is not', async () => {
  const database = { ping: () => Promise.reject(new Error('no')) };
  expect(await ask({ database })).toEqual({ up: true, database: false, redis: false });
});

test('something that never answers counts as not answering', async () => {
  const database = { ping: () => new Promise<never>(() => undefined) };
  expect(await ask({ redis, database })).toEqual({ up: true, database: false, redis: true });
});

test('a database that has fallen silent is asked anew the next time', async () => {
  const relay = await relayTo(options.server);
  const database = openDatabase({ ...options, server: relay.address, maxConnections: 1 });
  try {
    expect(await ask({ redis, database })).toMatchObject({ database: true });
    relay.silence();
    expect(await ask({ redis, database })).toMatchObject({ database: false });
    relay.heal();
    // the only connection is free again, and not only after the limit for every other question
    expect(await ask({ redis, database })).toMatchObject({ database: true });
  } finally {
    await database.close();
    await relay.close();
  }
});
