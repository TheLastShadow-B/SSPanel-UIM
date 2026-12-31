import { problem } from '@panel/contract';
import { beforeEach, expect, test } from 'vitest';
import { callers, calls, during, example } from '../testing/example.ts';
import { testApp, testRedis } from '../testing/harness.ts';

const redis = await testRedis();
const { app } = testApp({ features: [example], callers, redis });
let count = 0;
let key: string;

beforeEach(() => {
  calls.length = 0;
  during.create = () => undefined;
  key = `key-${++count}`;
});

const create = (name: string, headers: Record<string, string> = {}, target = app): Promise<Response> =>
  Promise.resolve(
    target.request('/api/v1/admin/things', {
      method: 'POST',
      body: JSON.stringify({ name }),
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer editor',
        'idempotency-key': key,
        ...headers,
      },
    }),
  );
const codeOf = async (response: Response): Promise<unknown> => {
  return problem.parse(await response.json()).code;
};

test('the same key and the same body give the first answer again', async () => {
  const first = await create('a');
  const second = await create('a');
  expect([first.status, second.status]).toEqual([201, 201]);
  expect(await second.text()).toBe(await first.text());
  expect(second.headers.get('location')).toBe(first.headers.get('location'));
  expect([first, second].map((one) => one.headers.get('idempotency-replayed'))).toEqual([null, 'true']);
  expect(second.headers.get('x-request-id')).not.toBe(first.headers.get('x-request-id'));
  expect(calls).toHaveLength(1);
});

test('the same key with another body is refused', async () => {
  await create('a');
  const second = await create('b');
  expect([second.status, await codeOf(second)]).toEqual([422, 'idempotency_key_reused']);
  expect(calls).toHaveLength(1);
});

test('two at the same moment run once', async () => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  during.create = () => promise;
  const both = [create('a'), create('a')];
  const refused = await Promise.race(both);
  expect([refused.status, await codeOf(refused), refused.headers.get('retry-after')]).toEqual([
    409,
    'request_in_progress',
    '1',
  ]);
  resolve(undefined);
  const statuses = (await Promise.all(both)).map(({ status }) => status);
  expect(statuses.sort()).toEqual([201, 409]);
  expect((await create('a')).status).toBe(201);
  expect(calls).toHaveLength(1);
});

test('without a key every request runs, and two callers never share one', async () => {
  const none = { 'idempotency-key': '' };
  expect((await create('a', none)).status).toBe(400);
  const plain = { 'content-type': 'application/json', authorization: 'Bearer editor' };
  for (let i = 0; i < 2; i++)
    await app.request('/api/v1/admin/things', { method: 'POST', body: '{"name":"a"}', headers: plain });
  expect(calls).toHaveLength(2);
  await create('a');
  await create('a', { authorization: 'Bearer operator' });
  expect(calls).toHaveLength(4);
});

test('after a failure the same key works again', async () => {
  during.create = () => {
    throw new Error('the database went away');
  };
  expect((await create('a')).status).toBe(500);
  during.create = () => undefined;
  expect((await create('a')).status).toBe(201);
});

test('a key that is too long or has other characters is refused', async () => {
  for (const wrong of ['x'.repeat(256), 'a b', 'ä']) {
    expect(await codeOf(await create('a', { 'idempotency-key': wrong }))).toBe('invalid_idempotency_key');
  }
  expect(calls).toEqual([]);
});

test('in Redis the key has the prefix and an end, and neither the key nor the answer can be read', async () => {
  await create('a-readable-name');
  const prefix = redis.options.keyPrefix ?? '';
  const names = await redis.keys(`${prefix}idempotency:*`);
  expect(names.length).toBeGreaterThan(0);
  for (const name of names.map((full) => full.slice(prefix.length))) {
    expect(name).not.toContain(key);
    expect(await redis.get(name)).not.toContain('a-readable-name');
    expect(await redis.pttl(name)).toBeGreaterThan(0);
  }
});

test('when Redis does not answer, a request with a key does not run', async () => {
  const alone = testApp({ features: [example], callers }).app;
  const refused = await create('a', {}, alone);
  expect([refused.status, await codeOf(refused)]).toEqual([503, 'unavailable']);
  expect(calls).toEqual([]);
});
