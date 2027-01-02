import { isBusy } from '../../../api/ask-again.ts';

/** Something that the page shows and asks for again. */
export interface Asked {
  /** When the last answer came, by the clock of the panel. */
  readonly at: number;
  /** The next question is on its way. */
  readonly isAsking: boolean;
  /** Why the last question has no answer. */
  readonly error: unknown;
  /** From one answer to the next question, where that is so long that the values are older than a minute by then. */
  readonly every?: number;
}

/** What is shown is as good as new for so long after the next answer should have come, unless something is at fault. */
const missedAfter = 60_000;

const isMissed = ({ at, every = 0 }: Asked, now: number): boolean => now - at > every + missedAfter;
/** A server that asks for a moment is no fault. */
const isFault = ({ error }: Asked): boolean => error !== null && !isBusy(error);

/**
 * Which of these the sentence about old values is about: the oldest of those of which there is something to say. Those
 * of which there is nothing have no part in it, however old they are. Undefined when there is none.
 */
export function oldestOf(
  asked: readonly Asked[],
  now: number,
  {
    isLate,
    isSigningIn,
  }: {
    /** A question has been on its way for longer than usual. */
    readonly isLate: boolean;
    /** None is on its way: they wait for somebody to sign in again. */
    readonly isSigningIn: boolean;
  },
): Asked | undefined {
  const isToBeSaid = (one: Asked): boolean => {
    if (isFault(one)) return true;
    if (one.error !== null) return now - one.at > missedAfter;
    return isMissed(one, now) && (isSigningIn || (one.isAsking && isLate));
  };
  return asked.filter(isToBeSaid).toSorted((a, b) => a.at - b.at)[0];
}

/**
 * What is left to say beside the list. When the list is old it says so itself, for what was read at about the same time
 * too. What was old already when the list had its last answer is older than the list says, and speaks for itself.
 */
export const notSaidByList = (own: readonly Asked[], list: Asked, now: number): readonly Asked[] =>
  isFault(list) || isMissed(list, now) ? own.filter((one) => isMissed(one, list.at)) : own;
