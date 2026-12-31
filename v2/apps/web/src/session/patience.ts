import { failedWith } from '../api/problem.ts';

/** A longer wait is for the person to hear of, not for the page to sit through. */
const longestSeconds = 5;
/** How often a refused try goes out again by itself. */
const most = 2;
/** The server counts from the moment it refused; a timer may end a little early, and coming too soon is held against us. */
const spareMs = 100;

/** Waits, and fails with an abort when somebody no longer wants that. */
export type Pause = (milliseconds: number, signal: AbortSignal) => Promise<void>;

export const pause: Pause = (milliseconds, signal) =>
  new Promise((done, stopped) => {
    signal.throwIfAborted();
    const stop = (): void => {
      clearTimeout(timer);
      stopped(new DOMException('no longer wanted', 'AbortError'));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', stop);
      done();
    }, milliseconds);
    signal.addEventListener('abort', stop, { once: true });
  });

/**
 * Tries to sign in, and again when the server only asks to wait a few seconds, because others are under way or the line
 * is full. Never sooner than it said: docs/sign-in.md, "Load". `stop` ends the waiting, not a try that is under way.
 */
export async function patiently<T>(attempt: () => Promise<T>, stop: AbortSignal, wait: Pause = pause): Promise<T> {
  for (let again = 0; ; again++) {
    try {
      return await attempt();
    } catch (error) {
      const seconds = failedWith(error, 'too_many_requests', 'too_busy') ? error.retryAfterSeconds : null;
      if (seconds === null || seconds > longestSeconds || again === most) throw error;
      await wait(seconds * 1000 + spareMs, stop);
    }
  }
}
