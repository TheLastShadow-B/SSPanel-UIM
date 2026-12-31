import { expect, test } from 'vitest';
import { inPieces, oneByOne } from './pieces.ts';
import { shared } from './shared.ts';

/** Work that ends when the test says so, with the number of its turn. */
function slowWork() {
  const ends: PromiseWithResolvers<number>[] = [];
  return {
    ends,
    work: () => {
      const end = Promise.withResolvers<number>();
      ends.push(end);
      return end.promise;
    },
  };
}
const turn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

test('those who ask together share the work, and whoever asks once it runs gets the next', async () => {
  const { ends, work } = slowWork();
  const ask = shared(work);
  const first = [ask(), ask()];
  await turn();
  expect(ends).toHaveLength(1);

  // these cannot know whether the work has looked already
  const second = [ask(), ask(), ask()];
  await turn();
  expect(ends).toHaveLength(1);
  ends[0]?.resolve(1);
  expect(await Promise.all(first)).toEqual([1, 1]);
  await turn();
  expect(ends).toHaveLength(2);

  const third = ask();
  ends[1]?.resolve(2);
  expect(await Promise.all(second)).toEqual([2, 2, 2]);
  await turn();
  ends[2]?.resolve(3);
  expect(await third).toBe(3);
  expect(ends).toHaveLength(3);
});

test('work that is done is never given out again', async () => {
  let count = 0;
  const ask = shared(() => Promise.resolve(++count));
  expect([await ask(), await ask(), await ask()]).toEqual([1, 2, 3]);
});

test('a failure is told to those who shared it, and the next work runs all the same', async () => {
  const { ends, work } = slowWork();
  const ask = shared(work);
  const first = Promise.allSettled([ask(), ask()]);
  await turn();
  const second = ask();
  ends[0]?.reject(new Error('no'));
  expect((await first).map(({ status }) => status)).toEqual(['rejected', 'rejected']);
  await turn();
  ends[1]?.resolve(2);
  expect(await second).toBe(2);
});

test('a long list is gone through in order, and others have their turns meanwhile', async () => {
  const items = Array.from({ length: 5001 }, (_, index) => index);
  const seen: number[] = [];
  let working = true;
  let turns = 0;
  const countTurns = async (): Promise<void> => {
    while (working) {
      await turn();
      turns++;
    }
  };
  const others = countTurns();
  await inPieces(items, (item) => seen.push(item));
  working = false;
  await others;
  expect(seen).toEqual(items);
  expect(turns).toBeGreaterThanOrEqual(10);
});

test('many who are ready at the same moment go on one by one, and others have their turns meanwhile', async () => {
  const wait = oneByOne();
  const order: (number | 'other')[] = [];
  await Promise.all([
    ...[1, 2, 3].map(async (number) => {
      await wait();
      order.push(number);
    }),
    (async () => {
      await turn();
      await turn();
      order.push('other');
    })(),
  ]);
  expect(order.filter((one) => one !== 'other')).toEqual([1, 2, 3]);
  expect(order.at(-1)).toBe(3);
});
