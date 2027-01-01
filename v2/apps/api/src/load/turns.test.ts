import { getEventListeners } from 'node:events';
import { setImmediate } from 'node:timers/promises';
import { expect, test, vi } from 'vitest';
import { LateError } from './late.ts';
import { HungUp, LineIsFull, turns } from './turns.ts';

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

test('as many rounds of the program pass before each piece as were asked for', async () => {
  for (const rounds of [1, 5]) {
    const takeTurn = turns(1, { rounds });
    let round = 0;
    const began: number[] = [];
    const all = Promise.all([1, 2, 3].map(() => takeTurn(() => Promise.resolve(began.push(round)))));
    while (began.length < 3) {
      await setImmediate();
      round++;
    }
    await all;
    const [first = 0, second = 0, third = 0] = began;
    expect([rounds, second - first, third - second]).toEqual([rounds, rounds, rounds]);
  }
});

/** Work that ends when the test says so, and the names of those who began. */
function slowWork() {
  const ends = new Map<string, () => void>();
  return {
    begun: (): string[] => [...ends.keys()],
    end: (name: string): void => ends.get(name)?.(),
    work: (name: string) => (): Promise<string> =>
      new Promise((resolve) => {
        ends.set(name, () => {
          resolve(name);
        });
      }),
  };
}

test('whoever hangs up leaves the line at once, and the others keep their places', async () => {
  const takeTurn = turns(1);
  const { begun, end, work } = slowWork();
  const callers = new Map(['a', 'b', 'c', 'd'].map((name) => [name, new AbortController()]));
  const take = (name: string): Promise<string> => takeTurn(work(name), callers.get(name)?.signal);
  const [a, b, c, d] = [take('a'), take('b'), take('c'), take('d')];
  await expect.poll(begun).toEqual(['a']);
  callers.get('b')?.abort();
  await expect(b).rejects.toThrow(HungUp);
  end('a');
  expect(await a).toBe('a');
  await expect.poll(begun).toEqual(['a', 'c']);
  // it runs already, so it is up to the work to look
  callers.get('c')?.abort();
  end('c');
  expect(await c).toBe('c');
  await expect.poll(begun).toEqual(['a', 'c', 'd']);
  end('d');
  expect(await d).toBe('d');
});

test('work is not begun for somebody who hung up before, or in the moment in which the turn came', async () => {
  const takeTurn = turns(1);
  const { begun, work } = slowWork();
  await expect(takeTurn(work('a'), AbortSignal.abort())).rejects.toThrow(HungUp);
  const caller = new AbortController();
  const late = takeTurn(work('b'), caller.signal);
  caller.abort();
  await expect(late).rejects.toThrow(HungUp);
  expect(begun()).toEqual([]);
  // and the turn is free again
  expect(await takeTurn(() => Promise.resolve('c'))).toBe('c');
});

test('so many can wait, and the next one is told at once', async () => {
  const takeTurn = turns(1, { mostWaiting: 2 });
  const { begun, end, work } = slowWork();
  const caller = new AbortController();
  const a = takeTurn(work('a'));
  expect(takeTurn.isFull()).toBe(false);
  const b = takeTurn(work('b'), caller.signal);
  expect(takeTurn.isFull()).toBe(false);
  const c = takeTurn(work('c'));
  expect(takeTurn.isFull()).toBe(true);
  await expect(takeTurn(work('d'))).rejects.toThrow(LineIsFull);
  caller.abort();
  await expect(b).rejects.toThrow(HungUp);
  expect(takeTurn.isFull()).toBe(false);
  const e = takeTurn(work('e'));
  for (const name of ['a', 'c', 'e']) {
    await expect.poll(begun).toContain(name);
    end(name);
  }
  expect(await Promise.all([a, c, e])).toEqual(['a', 'c', 'e']);
  expect(begun()).toEqual(['a', 'c', 'e']);
});

test('whoever has waited as long as was asked for is told so, and is not in the line any more', async () => {
  const takeTurn = turns(1, { patienceMs: 50, mostWaiting: 1 });
  const { begun, end, work } = slowWork();
  const a = takeTurn(work('a'));
  await expect(takeTurn(work('b'), new AbortController().signal)).rejects.toThrow(LateError);
  expect(takeTurn.isFull()).toBe(false);
  end('a');
  // whoever has the turn can take as long as it needs
  expect(await a).toBe('a');
  expect(await takeTurn(() => Promise.resolve('c'))).toBe('c');
  expect(begun()).toEqual(['a']);
});

test('where nobody may wait, whoever finds a free turn gets it, and only the next one is sent away', async () => {
  const takeTurn = turns(1, { mostWaiting: 0 });
  const { begun, end, work } = slowWork();
  expect(takeTurn.isFull()).toBe(false);
  const a = takeTurn(work('a'));
  expect(takeTurn.isFull()).toBe(true);
  await expect(takeTurn(work('b'))).rejects.toThrow(LineIsFull);
  await expect.poll(begun).toEqual(['a']);
  end('a');
  expect(await a).toBe('a');
});

test('whoever hung up before asking takes nobody a place in the line', async () => {
  const takeTurn = turns(1, { mostWaiting: 1 });
  const { begun, end, work } = slowWork();
  const a = takeTurn(work('a'));
  const gone = takeTurn(work('b'), AbortSignal.abort());
  expect(takeTurn.isFull()).toBe(false);
  const refused = expect(gone).rejects.toThrow(HungUp);
  await expect.poll(begun).toEqual(['a']);
  end('a');
  await Promise.all([a, refused]);
  // and a full line says the same to somebody who is gone as an empty one
  const full = turns(1, { mostWaiting: 0 });
  const b = full(work('b'));
  await expect(full(work('c'), AbortSignal.abort())).rejects.toThrow(HungUp);
  await expect.poll(begun).toEqual(['a', 'b']);
  end('b');
  await b;
});

test('whoever has had its turn leaves no timer and no listener behind', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    const takeTurn = turns(1, { patienceMs: 60_000 });
    const { signal } = new AbortController();
    await Promise.all([1, 2].map((name) => takeTurn(() => Promise.resolve(name), signal)));
    expect([vi.getTimerCount(), getEventListeners(signal, 'abort').length]).toEqual([0, 0]);
  } finally {
    vi.useRealTimers();
  }
});
