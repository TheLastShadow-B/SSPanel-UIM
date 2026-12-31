/**
 * How long shared work may take. Everybody who asks later waits for it, so it cannot be waited for without end, as
 * when a connection to the database is silent. A reading of 10,000 customers takes well under a second, also on a busy
 * machine, and nodes stop waiting after 5 seconds unless they are told otherwise. So only what is broken takes this
 * long. A shorter limit would also end work that is merely slow, and then nobody would get anything.
 */
const patienceMs = 10_000;

/**
 * How many pieces of work may be open that nobody waits for any more. Each can hold one connection to the database,
 * and there are ten for the whole program.
 */
const mostAbandoned = 5;

/**
 * Lets everybody who asks at about the same moment share one piece of work, such as reading a long table.
 *
 * Whoever asks gets work that began after they asked. What is under way already may have read the database before, so
 * they wait for the next one. A change in the database therefore counts for everybody who asks after it, as if each
 * had done the work alone. One runs and one waits at most, however many ask, and nothing is kept for later.
 *
 * Work that is not done in time is abandoned: those who share it get an error, its signal is aborted, and the next one
 * begins. What it still brings is thrown away. It cannot be ended from here, so it is open until it ends by itself.
 * While too many are open, whoever asks gets an error at once.
 */
export function shared<T>(work: (signal: AbortSignal) => Promise<T>): () => Promise<T> {
  let running: Promise<unknown> = Promise.resolve();
  let next: Promise<T> | undefined;
  let abandoned = 0;

  async function begin(): Promise<T> {
    next = undefined;
    if (abandoned >= mostAbandoned) {
      throw new Error(`the shared work cannot begin: ${abandoned} that began before have not ended`);
    }
    const leaving = new AbortController();
    const late = Promise.withResolvers<never>();
    const timer = setTimeout(() => {
      abandoned++;
      const error = new Error(`the shared work was not done after ${patienceMs / 1000} s`);
      leaving.abort(error);
      late.reject(error);
    }, patienceMs);
    timer.unref();
    const finish = async (): Promise<T> => {
      try {
        return await work(leaving.signal);
      } finally {
        clearTimeout(timer);
        if (leaving.signal.aborted) abandoned--;
      }
    };
    return Promise.race([finish(), late.promise]);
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
