import { useEffect, useState } from 'react';

/** How long after their last sign of life somebody counts as being there. */
const staysFor = 60_000;

/**
 * Whether somebody is at the page: until one minute after the pointer moved, a finger touched or scrolled, or a key was
 * pressed. What only stays where it was is no sign of life: a pointer at rest, the keyboard in the list, an open item.
 * Whoever gets to see a list has just asked for it, so they are there. While nobody sees the page, nobody is there, and
 * `visit` counts how often somebody has come back to it.
 */
export function useSomebodyThere(): { readonly isThere: boolean; readonly visit: number } {
  const [isThere, setIsThere] = useState(() => document.visibilityState !== 'hidden');
  const [visit, setVisit] = useState(0);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pointer: readonly [x: number, y: number] | undefined;
    const leave = (): void => {
      clearTimeout(timer);
      setIsThere(false);
    };
    const stayOn = (): void => {
      clearTimeout(timer);
      timer = setTimeout(leave, staysFor);
    };
    const stir = (): void => {
      stayOn();
      setIsThere(true);
    };
    const move = ({ screenX, screenY }: PointerEvent): void => {
      // a browser also tells of a pointer at rest, when the page moves below it
      const hasMoved = pointer?.[0] !== screenX || pointer[1] !== screenY;
      pointer = [screenX, screenY];
      if (hasMoved) stir();
    };
    const look = (): void => {
      if (document.visibilityState === 'hidden') leave();
      else setVisit((count) => count + 1);
    };

    const listening = new AbortController();
    const options = { capture: true, passive: true, signal: listening.signal };
    document.addEventListener('pointermove', move, options);
    // A scroll by itself is no sign: the page scrolls too. The browser takes a finger that scrolls away from the pointer.
    for (const sign of ['pointerdown', 'touchmove', 'wheel', 'keydown'] as const) {
      document.addEventListener(sign, stir, options);
    }
    document.addEventListener('visibilitychange', look, { signal: listening.signal });
    if (document.visibilityState !== 'hidden') stayOn();
    return () => {
      clearTimeout(timer);
      listening.abort();
    };
  }, []);
  return { isThere, visit };
}
