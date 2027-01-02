import type { Tested } from './diagnosis.ts';
import { failuresOfAFault, isAhead, times } from './times.ts';

/** What results that are looked at together say about now. */
export interface Compared {
  readonly works: readonly Tested[];
  readonly fails: readonly Tested[];
  /** One of them is not as new as the others, or is being tried again, and it is worth waiting for it. */
  readonly isWaiting: boolean;
}

/** Whether a result still says something: an old one does not, and neither does one from before the clock was set back. */
export const isKnown = ({ at }: Pick<Tested, 'at'>, now: number): boolean =>
  now - at < times.silence && !isAhead(at, now);

const newest = (tests: readonly Tested[]): number => Math.max(-Infinity, ...tests.map(({ since }) => since));

/** When the last change began: what follows until everything was tried again belongs to it, because it is found bit by bit. */
export function changeBegan(tests: readonly Tested[]): number {
  const last = newest(tests);
  return Math.min(Infinity, ...tests.map(({ since }) => since).filter((since) => last - since <= times.turn));
}

/**
 * Compares results of several watchers, or through several entries. They are not made at the same moment, so two that
 * differ can both be right, one after the other. Each says since when it has been so: when one of them was made before
 * the other began, it is outdated, and the same watcher tests it again in the next round. Until then there is nothing to
 * say, but nobody waits for it longer than for anything else.
 *
 * `isTired`: nobody waits for this node any more, because it failed again and again and was good again each time before
 * the others had come round. They did come round meanwhile, and it worked from there, so what they said last counts.
 */
export function compare(
  tests: readonly Tested[],
  now: number,
  isTired: (node: number) => boolean = () => false,
): Compared {
  const working = tests.filter(({ failures }) => failures === 0);
  const failing = tests.filter(({ failures }) => failures >= failuresOfAFault);
  const [lastFailure, lastSuccess] = [newest(failing), newest(working)];
  const works = working.filter(({ at, node }) => at >= lastFailure || isTired(node));
  const fails = failing.filter(({ at }) => at >= lastSuccess);
  const isPatient = (began: number): boolean => now - began < times.wait;
  const beingTried = tests.filter(({ failures }) => failures > 0 && failures < failuresOfAFault);
  const isWaiting =
    (works.length < working.length && isPatient(changeBegan(failing))) ||
    (fails.length < failing.length && isPatient(changeBegan(working))) ||
    (beingTried.length > 0 && isPatient(failing.length > 0 ? changeBegan(failing) : changeBegan(beingTried)));
  return { works, fails, isWaiting };
}
