import { ApiProblem, failedWith, fewSeconds } from '../api/problem.ts';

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

/** What patience needs of the world. */
interface World {
  /** What each of several clocks says, in milliseconds. */
  readonly now?: () => readonly number[];
  readonly wait?: Pause;
}

/** The clock of the device can be put right meanwhile, and the other one can stand still while the device sleeps. */
const bothClocks = (): readonly number[] => [Date.now(), performance.now()];

/** How long nobody is let in, and what the clocks said when that began. */
interface Wait {
  readonly since: readonly number[];
  readonly milliseconds: number;
}

/** Sends a try for this email address. `stop` ends the waiting, not a try that is under way. */
export type Patiently = <T>(email: string, attempt: () => Promise<T>, stop: AbortSignal) => Promise<T>;

/**
 * Keeps to what the server says about when to come again. Coming sooner is held against whoever does: docs/sign-in.md,
 * "Load". It remembers that for the whole page, so it holds for a corrected password as well, and for the window after
 * the screen.
 *
 * A wait of a few seconds, because others are under way or the line is full, is waited for, and the try goes out again
 * by itself, twice at most. A longer one is said at once, with what is left of it, and nothing is sent. It belongs to
 * the email address: another one may have a try of its own.
 *
 * A wait is over as soon as one of the clocks says so, so that nobody waits for a time that has passed.
 */
export function createPatience({ now = bothClocks, wait = pause }: World = {}): Patiently {
  /** It holds for everybody, whatever they type. */
  let short: Wait = { since: now(), milliseconds: 0 };
  /** What the server said about an email address, and how long that holds. */
  const refusals = new Map<string, Wait & { readonly problem: ApiProblem }>();
  const restOf = ({ since, milliseconds }: Wait): number =>
    milliseconds - Math.max(...now().map((time, clock) => time - (since[clock] ?? time)));

  return async (email, attempt, stop) => {
    const key = email.trim().toLowerCase();
    for (let again = 0; ; again++) {
      const refusal = refusals.get(key);
      const rest = Math.max(restOf(short), refusal ? restOf(refusal) : 0);
      if (refusal && rest > fewSeconds * 1000) throw withRest(refusal.problem, Math.ceil(rest / 1000));
      if (rest > 0) await wait(rest + spareMs, stop);
      try {
        return await attempt();
      } catch (error) {
        if (!failedWith(error, 'too_many_requests', 'too_busy') || error.retryAfterSeconds === null) throw error;
        const seconds = error.retryAfterSeconds;
        const asked = { since: now(), milliseconds: seconds * 1000 };
        if (seconds > fewSeconds) refusals.set(key, { ...asked, problem: error });
        else short = asked;
        if (seconds > fewSeconds || again === most) throw error;
      }
    }
  };
}

/** The same refusal, a while later. */
const withRest = ({ message, status, code, errors, requestId }: ApiProblem, seconds: number): ApiProblem =>
  new ApiProblem({ title: message, status, code, errors, request_id: requestId }, seconds);
