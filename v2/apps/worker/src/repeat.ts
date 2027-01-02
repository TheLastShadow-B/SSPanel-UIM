/** Work that is done again and again until it is stopped. */
export interface Repeated {
  /** Does it now, or right after the one that is going on. */
  now(): void;
  /** Resolves when the last one has ended. */
  stop(): Promise<void>;
}

/**
 * Begins `work` every so many milliseconds, and never while it is still going on: one that takes longer is followed by
 * the next at once. `work` must not throw.
 */
export function repeat(work: () => Promise<void>, everyMs: number): Repeated {
  const state = { isWanted: false, isStopped: false };
  let running: Promise<void> | undefined;
  const run = async (): Promise<void> => {
    while (state.isWanted) {
      state.isWanted = false;
      await work();
    }
    running = undefined;
  };
  const begin = (): void => {
    if (state.isStopped) return;
    state.isWanted = true;
    running ??= run();
  };
  const timer = setInterval(begin, everyMs);
  begin();
  return {
    now: begin,
    stop: async () => {
      state.isStopped = true;
      state.isWanted = false;
      clearInterval(timer);
      await running;
    },
  };
}
