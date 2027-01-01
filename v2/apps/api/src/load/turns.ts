import { setImmediate } from 'node:timers/promises';
import { LateError } from './late.ts';

/** Whoever asked for the work has closed the connection, so the work was not begun, or not finished. */
export class HungUp extends Error {
  override readonly name = 'HungUp';
}

/** As many as can wait do so already. */
export class LineIsFull extends Error {
  override readonly name = 'LineIsFull';
}

/** Ends work that nobody waits for any more. Worth asking before each step that costs something. */
export function refuseHungUp({ aborted }: AbortSignal): void {
  if (aborted) throw new HungUp();
}

export interface TakeTurn {
  /**
   * Does the work when its turn has come. `signal` is that of the request it is for: whoever hangs up leaves the line,
   * and this throws HungUp. Throws LineIsFull at once when nobody else can wait.
   */
  <T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T>;
  /** Whether the next one would be sent away. */
  readonly isFull: () => boolean;
}

export interface TurnOptions {
  /** How many can wait. Without it, as many as come. */
  readonly mostWaiting?: number;
  /**
   * How many rounds of its loop the program makes before each piece. In each round it takes one new connection, and
   * goes on with everything that has an answer from the database. A round in which nothing has arrived costs next to
   * nothing. With one round, each new connection waits for a whole piece, so a few dozen of them wait for seconds.
   */
  readonly rounds?: number;
  /**
   * Whoever has waited that long for a turn gets a `LateError`. It is for those who ask again by themselves: without
   * it, they would be more and more while the database is slow.
   */
  readonly patienceMs?: number;
}

/**
 * Lets so many pieces of work run at the same time. The others wait in the order in which they came, and before each
 * of them the program sees to whatever else has arrived. It is for work that is long in itself and that many ask for at
 * the same moment: the reports of the nodes, and the subscriptions.
 *
 * A subscription of 500 nodes takes some 30 ms in which this process can do nothing else, and a few MB. Without turns,
 * 200 apps that ask at the same moment would keep everybody else waiting for seconds, and take a GB.
 */
export function turns(
  most: number,
  { mostWaiting = Number.POSITIVE_INFINITY, rounds = 1, patienceMs }: TurnOptions = {},
): TakeTurn {
  let running = 0;
  const waiting = new Set<() => void>();
  const isFull = (): boolean => running >= most && waiting.size >= mostWaiting;

  async function itsTurn(signal: AbortSignal | undefined): Promise<void> {
    const turn = Promise.withResolvers<undefined>();
    const go = (): void => {
      turn.resolve(undefined);
    };
    const leave = (error: Error): void => {
      waiting.delete(go);
      turn.reject(error);
    };
    const hangUp = (): void => {
      leave(new HungUp());
    };
    waiting.add(go);
    signal?.addEventListener('abort', hangUp, { once: true });
    const timer =
      patienceMs === undefined
        ? undefined
        : setTimeout(leave, patienceMs, new LateError('it was not its turn in time'));
    try {
      await turn.promise;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', hangUp);
    }
  }

  const takeTurn = async <T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T> => {
    if (signal) refuseHungUp(signal);
    if (isFull()) throw new LineIsFull();
    if (running < most) running++;
    // whoever is done hands over the turn, so the number stays the same
    else await itsTurn(signal);
    try {
      for (let round = 0; round < rounds; round++) await setImmediate();
      if (signal) refuseHungUp(signal);
      return await work();
    } finally {
      const [next] = waiting;
      if (next) {
        waiting.delete(next);
        next();
      } else running--;
    }
  };
  return Object.assign(takeTurn, { isFull });
}
