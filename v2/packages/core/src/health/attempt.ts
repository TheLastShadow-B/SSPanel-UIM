import { times } from './times.ts';

/** How far a connection of a watcher got, each step after those before it. Only one that brought a page worked. */
export const steps = ['nothing', 'name', 'connection', 'sign_in', 'page'] as const;
export type Step = (typeof steps)[number];

/** One attempt of a watcher to use a node as a customer does. All times are seconds since 1970, by the panel's clock. */
export interface Attempt {
  /** When the round began that it belongs to. */
  readonly round: number;
  readonly at: number;
  readonly reached: Step;
}

/** What is known after an attempt. */
export interface Counted extends Attempt {
  /** How many in a row have failed. 0: the last one worked. */
  readonly failures: number;
  /** Since when it has been so: the first of the attempts in a row that failed, or that worked. */
  readonly since: number;
}

/**
 * Counts an attempt. `before` is what the one before it left behind. One from before a silence does not count, because
 * nobody knows what happened meanwhile, and neither does one that is stamped later than this one.
 */
export function countAttempt(before: Counted | undefined, attempt: Attempt): Counted {
  const follows = before !== undefined && attempt.at >= before.at && attempt.at - before.at < times.silence;
  const failures = attempt.reached === 'page' ? 0 : (follows ? before.failures : 0) + 1;
  const goesOn = follows && before.failures > 0 === failures > 0;
  return { ...attempt, failures, since: goesOn ? before.since : attempt.at };
}
