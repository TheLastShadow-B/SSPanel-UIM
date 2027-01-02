import { useEffect, useState } from 'react';

/** How long after their last sign of life somebody counts as being there. */
const staysFor = 60_000;
/** An answer that comes so soon after somebody came back was asked for because they did. They have touched nothing yet. */
const arrivesWithin = 5_000;

const isSeen = (): boolean => document.visibilityState !== 'hidden';

/**
 * Whether somebody is at the page: until one minute after the pointer moved, a finger touched or scrolled, or a key was
 * pressed. What only stays where it was is no sign of life: a pointer at rest, the keyboard in the list, an open item.
 * Whoever gets to see a list has just asked for it, so they are there. While nobody sees the page, nobody is there, and
 * to come back to it is no sign of life either.
 *
 * `visit` tells for five seconds that somebody has just come back, and which time that is. Later it is null.
 */
export function useSomebodyThere(
  /** They come from another page to a list that was known already. */
  isBack: boolean,
): { readonly isThere: boolean; readonly visit: number | null } {
  const [isThere, setIsThere] = useState(isSeen);
  const [visit, setVisit] = useState(0);
  const [isArriving, setIsArriving] = useState(isBack);
  useEffect(() => {
    let leaving: ReturnType<typeof setTimeout> | undefined;
    let arriving: ReturnType<typeof setTimeout> | undefined;
    let lastSign = -Infinity;
    let pointer: readonly [x: number, y: number] | undefined;
    /** For as long as the last sign of life counts. */
    const stayOn = (): void => {
      clearTimeout(leaving);
      const left = lastSign + staysFor - Date.now();
      setIsThere(left > 0);
      if (left > 0) leaving = setTimeout(setIsThere, left, false);
    };
    const stir = (): void => {
      lastSign = Date.now();
      stayOn();
    };
    const arrive = (): void => {
      clearTimeout(arriving);
      setIsArriving(true);
      arriving = setTimeout(setIsArriving, arrivesWithin, false);
    };
    const move = ({ screenX, screenY }: PointerEvent): void => {
      // a browser also tells of a pointer at rest, when the page moves below it
      const hasMoved = pointer?.[0] !== screenX || pointer[1] !== screenY;
      pointer = [screenX, screenY];
      if (hasMoved) stir();
    };
    const look = (): void => {
      if (isSeen()) {
        setVisit((count) => count + 1);
        arrive();
        stayOn();
      } else {
        clearTimeout(leaving);
        setIsThere(false);
      }
    };

    const listening = new AbortController();
    const options = { capture: true, passive: true, signal: listening.signal };
    document.addEventListener('pointermove', move, options);
    // A scroll by itself is no sign: the page scrolls too. The browser takes a finger that scrolls away from the pointer.
    for (const sign of ['pointerdown', 'touchmove', 'wheel', 'keydown'] as const) {
      document.addEventListener(sign, stir, options);
    }
    document.addEventListener('visibilitychange', look, { signal: listening.signal });
    if (isSeen()) stir();
    if (isBack) arrive();
    return () => {
      clearTimeout(leaving);
      clearTimeout(arriving);
      listening.abort();
    };
  }, [isBack]);
  return { isThere, visit: isArriving ? visit : null };
}
