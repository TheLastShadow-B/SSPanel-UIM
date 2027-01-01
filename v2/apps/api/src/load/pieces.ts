import { setImmediate } from 'node:timers/promises';
import { turns } from './turns.ts';

/** How many rows are looked at in one go. For most work that takes a few milliseconds. */
const usualPiece = 500;

/**
 * Does something with each item of a long list, and lets everything else that waits have a turn after every few hundred.
 * The program has one thread: while it goes through a list, it answers nobody. Items that are much work each need a
 * smaller `piece`.
 */
export async function inPieces<T>(items: readonly T[], each: (item: T) => void, piece = usualPiece): Promise<void> {
  for (let from = 0; from < items.length; from += piece) {
    if (from > 0) await setImmediate();
    for (const item of items.slice(from, from + piece)) each(item);
  }
}

/**
 * Lets those who come through one at a time, and everything else have a turn after each. It is for what many are given
 * at the same moment and what takes a moment for each of them, such as sending a long answer.
 */
export function oneByOne(): () => Promise<void> {
  const takeTurn = turns(1);
  return () => takeTurn(() => Promise.resolve());
}
