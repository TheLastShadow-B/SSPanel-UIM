import { LateError } from './late.ts';

/**
 * How long shared work may take. Everybody who asks later waits for it, so it gets less time than a question to the
 * database, which costs only the one who asked. A reading of 10,000 customers takes well under a second, also on a busy
 * machine, and nodes stop waiting after 5 seconds unless they are told otherwise. So only what is broken takes this
 * long. A shorter limit would also end work that is merely slow, and then nobody would get anything.
 */
const patienceMs = 10_000;

/**
 * Lets everybody who asks at about the same moment share one piece of work, such as reading a long table.
 *
 * Whoever asks gets work that began after they asked. What is under way already may have read the database before, so
 * they wait for the next one. A change in the database therefore counts for everybody who asks after it, as if each
 * had done the work alone. One runs and one waits at most, however many ask, and nothing is kept for later.
 *
 * Work that is not done in time is abandoned: those who share it get a `LateError`, its signal is aborted, and the next one
 * begins. What it still brings is thrown away. It ends with the question it is at, which has a limit too: 20 seconds
 * unless the configuration says otherwise. So two or three that were abandoned can be open at a time, never more and
 * more.
 */
export function shared<T>(work: (signal: AbortSignal) => Promise<T>): () => Promise<T> {
  let running: Promise<unknown> = Promise.resolve();
  let next: Promise<T> | undefined;

  async function begin(): Promise<T> {
    next = undefined;
    const leaving = new AbortController();
    const late = Promise.withResolvers<never>();
    const timer = setTimeout(() => {
      const error = new LateError(`the shared work was not done after ${patienceMs / 1000} s`);
      leaving.abort(error);
      late.reject(error);
    }, patienceMs);
    timer.unref();
    try {
      return await Promise.race([work(leaving.signal), late.promise]);
    } finally {
      clearTimeout(timer);
    }
  }

  return () => {
    next ??= running.then(begin);
    const mine = next;
    // only that it has ended, not what came of it: that would stay in memory until the next one
    running = mine.then(
      () => undefined,
      () => undefined,
    );
    return mine;
  };
}
