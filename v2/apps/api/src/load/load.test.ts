import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { afterEach, describe, expect, test, vi } from 'vitest';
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
/** Whether a timer keeps the program from stopping. */
const holds = (timer: unknown): unknown =>
  typeof timer === 'object' && timer !== null && 'hasRef' in timer && typeof timer.hasRef === 'function'
    ? Reflect.apply(timer.hasRef, timer, [])
    : 'no timer';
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

describe('work that does not end', () => {
  const limit = 10_000;
  const pass = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);
  const stopTime = (): unknown => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  afterEach(() => {
    vi.useRealTimers();
  });

  test('fails those who share it after ten seconds, and whoever came later gets the next', async () => {
    stopTime();
    const { ends, work } = slowWork();
    const ask = shared(work);
    const first = Promise.allSettled([ask(), ask()]);
    let failed = false;
    void first.then(() => (failed = true));
    await turn();
    const second = [ask(), ask()];

    await pass(limit - 1);
    expect([failed, ends.length]).toEqual([false, 1]);
    await pass(1);
    for (const one of await first)
      expect(one).toMatchObject({ reason: { message: 'the shared work was not done after 10 s' } });
    await turn();
    expect(ends).toHaveLength(2);
    ends[1]?.resolve(2);
    expect(await Promise.all(second)).toEqual([2, 2]);
  });

  test('is given to nobody when it ends after all, and a late failure disturbs nobody', async () => {
    stopTime();
    const unhandled: unknown[] = [];
    const note = (reason: unknown): void => void unhandled.push(reason);
    process.on('unhandledRejection', note);
    const { ends, work } = slowWork();
    const ask = shared(work);
    const abandoned: Promise<unknown>[] = [];
    for (let count = 0; count < 2; count++) {
      abandoned.push(expect(ask()).rejects.toThrow('not done'));
      await turn();
      await pass(limit);
    }
    await Promise.all(abandoned);

    const mine = ask();
    await turn();
    ends[0]?.resolve(1);
    ends[1]?.reject(new Error('late'));
    await turn();
    ends[2]?.resolve(3);
    expect(await mine).toBe(3);
    await turn();
    process.off('unhandledRejection', note);
    expect(unhandled).toEqual([]);
  });

  test('is told that nobody waits any more', async () => {
    stopTime();
    const signals: AbortSignal[] = [];
    const ask = shared((signal) => {
      signals.push(signal);
      return signals.length === 1 ? new Promise<never>(() => undefined) : Promise.resolve();
    });
    const lost = expect(ask()).rejects.toThrow('not done');
    await turn();
    expect(signals.map(({ aborted }) => aborted)).toEqual([false]);
    await pass(limit);
    await lost;
    await ask();
    await pass(limit);
    expect(signals.map(({ aborted }) => aborted)).toEqual([true, false]);
  });

  test('is begun five times at most, until one of them has ended', async () => {
    stopTime();
    const { ends, work } = slowWork();
    const ask = shared(work);
    for (let count = 0; count < 5; count++) {
      const lost = expect(ask()).rejects.toThrow('not done');
      await turn();
      await pass(limit);
      await lost;
    }
    expect(ends).toHaveLength(5);
    // nobody waits for what cannot begin
    await expect(ask()).rejects.toThrow('5 that began before have not ended');
    await expect(ask()).rejects.toThrow('5 that began before have not ended');
    expect(ends).toHaveLength(5);

    ends[3]?.reject(new Error('late'));
    await turn();
    const mine = ask();
    await turn();
    expect(ends).toHaveLength(6);
    ends[5]?.resolve(6);
    expect(await mine).toBe(6);
  });

  test('leaves nothing in memory once it has ended', async () => {
    stopTime();
    setFlagsFromString('--expose-gc');
    const collect: unknown = runInNewContext('gc');
    if (typeof collect !== 'function') throw new Error('the garbage collector cannot be called');
    const goOn = Promise.withResolvers<undefined>();
    let brought: WeakRef<object> | undefined;
    const ask = shared(async () => {
      await goOn.promise;
      const rows = { rows: Array.from({ length: 1000 }, (_, id) => ({ id })) };
      brought = new WeakRef(rows);
      return rows;
    });
    const lost = expect(ask()).rejects.toThrow('not done');
    await turn();
    await pass(limit);
    await lost;
    goOn.resolve(undefined);
    await turn();
    expect(brought).toBeDefined();
    Reflect.apply(collect, undefined, []);
    expect(brought?.deref()).toBeUndefined();
    expect(ask).toBeTypeOf('function');
  });

  test('is watched by a timer that goes when the work ends, and never keeps the program from stopping', async () => {
    stopTime();
    const set = vi.spyOn(globalThis, 'setTimeout');
    const works: (() => Promise<number>)[] = [
      () => Promise.resolve(1),
      () => Promise.reject(new Error('no')),
      () => {
        throw new Error('no');
      },
    ];
    for (const work of works) {
      await Promise.allSettled([shared(work)()]);
      expect(vi.getTimerCount()).toBe(0);
    }
    expect(set.mock.results.map(({ value }) => holds(value))).toEqual([false, false, false]);
    set.mockRestore();
  });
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
