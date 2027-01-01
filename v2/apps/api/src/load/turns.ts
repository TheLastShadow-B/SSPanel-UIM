import { setImmediate } from 'node:timers/promises';
import { LateError } from './late.ts';

export type TakeTurn = <T>(work: () => Promise<T>) => Promise<T>;

/**
 * Lets so many pieces of work run at the same time. The others wait in the order in which they came, and before each
 * of them the program sees to whatever else has arrived. It is for work that is long in itself and that many ask for at
 * the same moment: the reports of the nodes, and the subscriptions.
 *
 * A subscription of 500 nodes takes some 30 ms in which this process can do nothing else, and a few MB. Without turns,
 * 200 apps that ask at the same moment would keep everybody else waiting for seconds, and take a GB.
 *
 * With `patienceMs`, whoever has waited that long for a turn gets a `LateError`. It is for those who ask again by
 * themselves: without it, they would be more and more while the database is slow.
 */
export function turns(most: number, { patienceMs }: { readonly patienceMs?: number } = {}): TakeTurn {
  let running = 0;
  const waiting = new Set<() => void>();

  async function wait(): Promise<void> {
    const turn = Promise.withResolvers<undefined>();
    const go = (): void => {
      turn.resolve(undefined);
    };
    waiting.add(go);
    const giveUp = (): void => {
      waiting.delete(go);
      turn.reject(new LateError('it was not its turn in time'));
    };
    const timer = patienceMs === undefined ? undefined : setTimeout(giveUp, patienceMs);
    try {
      await turn.promise;
    } finally {
      clearTimeout(timer);
    }
  }

  return async (work) => {
    if (running < most) running++;
    // whoever is done hands over the turn, so the number stays the same
    else await wait();
    try {
      await setImmediate();
      return await work();
    } finally {
      const [next] = waiting;
      if (next) {
        waiting.delete(next);
        next();
      } else running--;
    }
  };
}
