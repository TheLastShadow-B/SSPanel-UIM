/** Something that the page shows and asks for again. */
export interface Asked {
  /** When the last answer came, by the clock of the panel. */
  readonly at: number;
  /** The next question is on its way. */
  readonly isAsking: boolean;
  /** Why the last question has no answer. */
  readonly error: unknown;
}

/** There is nothing to say about it. */
export const asItShouldBe: Asked = { at: Infinity, isAsking: false, error: null };

/** So much later than usual, an answer is missed. */
const missedAfter = 60_000;

/**
 * Which of these the sentence about old values is about: the oldest of those whose last question failed, or whose next
 * answer should have come a minute ago, as for somebody who was not here. Undefined when there is none.
 */
export const oldestOf = (
  asked: readonly (Asked & { readonly every: number })[],
  now: number,
): (Asked & { readonly every: number }) | undefined =>
  asked
    .filter(({ at, every, error }) => error !== null || now - at > every + missedAfter)
    .toSorted((a, b) => a.at - b.at)[0];
