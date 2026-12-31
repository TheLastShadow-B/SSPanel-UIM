/**
 * Lets everybody who asks at about the same moment share one piece of work, such as reading a long table.
 *
 * Whoever asks gets work that began after they asked. What is under way already may have read the database before, so
 * they wait for the next one. A change in the database therefore counts for everybody who asks after it, as if each
 * had done the work alone. One runs and one waits at most, however many ask, and nothing is kept for later.
 */
export function shared<T>(work: () => Promise<T>): () => Promise<T> {
  let running: Promise<unknown> = Promise.resolve();
  let next: Promise<T> | undefined;
  return () => {
    next ??= running.then(() => {
      next = undefined;
      return work();
    });
    const mine = next;
    // only that it has ended, not what came of it: that would stay in memory until the next one
    running = mine.then(
      () => undefined,
      () => undefined,
    );
    return mine;
  };
}
