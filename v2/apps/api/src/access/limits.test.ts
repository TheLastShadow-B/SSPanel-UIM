import { fixedClock } from '@panel/core';
import { expect, test } from 'vitest';
import { testRedis } from '../testing/harness.ts';
import { withinLimits, type Limit } from './limits.ts';

const redis = await testRedis();
const realTime = fixedClock(new Date('2027-01-01T00:00:00Z'));
const ask = (...limits: readonly Limit[]): Promise<boolean> => withinLimits({ redis, realTime }, limits);
const times = async (count: number, ...limits: readonly Limit[]): Promise<boolean[]> => {
  const answers: boolean[] = [];
  for (let i = 0; i < count; i++) answers.push(await ask(...limits));
  return answers;
};

test('so many are let through, and the minute begins with the first one that is counted', async () => {
  const limit = { name: 'minute', who: 'a', most: 2 };
  expect(await times(1, limit)).toEqual([true]);
  realTime.advance(59_000);
  expect(await times(2, limit)).toEqual([true, false]);
  // the refused ones have not made it longer
  realTime.advance(999);
  expect(await ask(limit)).toBe(false);
  realTime.advance(1);
  expect(await times(3, limit)).toEqual([true, true, false]);
});

test('each sender and each limit counts for itself', async () => {
  const limit = { name: 'one', who: 'a', most: 1 };
  expect(await times(2, limit)).toEqual([true, false]);
  expect(await ask({ ...limit, who: 'b' })).toBe(true);
  expect(await ask({ ...limit, name: 'other' })).toBe(true);
});

test('what one limit refuses is counted by those before it, and by none behind it', async () => {
  const of = (who: string): Limit => ({ name: 'row', who, most: 2 });
  const [first, second, third] = [of('x'), of('y'), of('z')];
  expect(await times(2, second)).toEqual([true, true]);
  expect(await ask(first, second, third)).toBe(false);
  expect(await times(2, first)).toEqual([true, false]);
  expect(await times(3, third)).toEqual([true, true, false]);
});

test('requests at the same moment do not get past a limit together', async () => {
  const limit = { name: 'together', who: 'a', most: 10 };
  const answers = await Promise.all(Array.from({ length: 50 }, () => ask(limit)));
  expect(answers.filter(Boolean)).toHaveLength(10);
});

test('Redis holds no sender in the clear, and forgets a limit after its minute', async () => {
  await ask({ name: 'traces', who: 'a-secret-key', most: 5 });
  const prefix = redis.options.keyPrefix ?? '';
  const [key = '', ...more] = await redis.keys(`${prefix}limit:traces:*`);
  expect(more).toEqual([]);
  expect(key).not.toContain('a-secret-key');
  // 256 bits that can be read, so two senders never share a limit
  expect(key.slice(prefix.length)).toMatch(/^limit:traces:[\w-]{43}$/);
  const left = await redis.pttl(key.slice(prefix.length));
  expect(left).toBeGreaterThan(50_000);
  expect(left).toBeLessThanOrEqual(60_000);
});
