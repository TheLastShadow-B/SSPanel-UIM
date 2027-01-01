import { setImmediate } from 'node:timers/promises';

export type TakeTurn = <T>(work: () => Promise<T>) => Promise<T>;

/**
 * Lets so many pieces of work run at the same time. The others wait in the order in which they came, and before each
 * of them the program sees to whatever else has arrived. It is for work that is long in itself and that many ask for at
 * the same moment: the reports of the nodes, and the subscriptions.
 *
 * A subscription of 500 nodes takes some 30 ms in which this process can do nothing else, and a few MB. Without turns,
 * 200 apps that ask at the same moment would keep everybody else waiting for seconds, and take a GB.
 */
export function turns(most: number): TakeTurn {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async (work) => {
    if (running < most) running++;
    // whoever is done hands over the turn, so the number stays the same
    else await new Promise<void>((go) => void waiting.push(go));
    try {
      await setImmediate();
      return await work();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  };
}
