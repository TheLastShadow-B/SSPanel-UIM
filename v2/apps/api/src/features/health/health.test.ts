import { health as answer } from '@panel/contract';
import { expect, test } from 'vitest';
import { testApp, testRedis, type TestOptions } from '../../testing/harness.ts';
import { health } from './index.ts';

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
