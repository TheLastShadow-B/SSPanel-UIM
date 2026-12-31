import { setImmediate } from 'node:timers/promises';
import { expect, test } from 'vitest';
import { turns } from './turns.ts';

test('so many run at the same time, in their order, and one that fails keeps nobody waiting', async () => {
  const takeTurn = turns(2);
  const seen: string[] = [];
  let running = 0;
  const work = (name: number) => async () => {
    running++;
    seen.push(`${name} with ${running}`);
    await setImmediate();
    await setImmediate();
    running--;
    if (name === 1) throw new Error('one failed');
    return name;
  };
  for (let round = 0; round < 2; round++) {
    const all = await Promise.allSettled([0, 1, 2, 3, 4].map((name) => takeTurn(work(name))));
    expect(all.map((one) => (one.status === 'fulfilled' ? one.value : 'failed'))).toEqual([0, 'failed', 2, 3, 4]);
  }
  expect(seen.map((one) => Number(one[0]))).toEqual([0, 1, 2, 3, 4, 0, 1, 2, 3, 4]);
  expect(seen.filter((one) => /with [^12]/.test(one))).toEqual([]);
  expect(seen).toContain('1 with 2');
});

test('between two pieces of work, whatever else has arrived is seen to', async () => {
  const takeTurn = turns(1);
  const seen: string[] = [];
  const all = Promise.all([1, 2, 3].map((name) => takeTurn(() => Promise.resolve(seen.push(`file ${name}`)))));
  for (let i = 1; i <= 2; i++) {
    await setImmediate();
    seen.push('something else');
  }
  await all;
  expect(seen.slice(0, 4)).toEqual(['file 1', 'something else', 'file 2', 'something else']);
});
