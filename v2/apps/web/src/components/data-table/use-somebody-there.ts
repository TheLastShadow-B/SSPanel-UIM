import { useEffect, useState, type FocusEvent } from 'react';

/**
 * Whether somebody is at a part of the page: a pointer rests on it, a finger is on it, or the keyboard is in it. The
 * keyboard counts only when it is used: after a click it is still where the click was, long after the person has gone.
 * While nobody sees the page, nobody is there. `visit` counts how often somebody has come back to the page.
 */
export function useSomebodyThere() {
  const [isPointed, setIsPointed] = useState(false);
  const [isAtKeyboard, setIsAtKeyboard] = useState(false);
  const [visit, setVisit] = useState(0);
  useEffect(() => {
    const look = (): void => {
      if (document.visibilityState === 'hidden') {
        setIsPointed(false);
        setIsAtKeyboard(false);
      } else setVisit((count) => count + 1);
    };
    document.addEventListener('visibilitychange', look);
    return () => {
      document.removeEventListener('visibilitychange', look);
    };
  }, []);
  const arrive = (): void => {
    setIsPointed(true);
  };
  return {
    isThere: isPointed || isAtKeyboard,
    visit,
    handlers: {
      onPointerEnter: arrive,
      // it can have been there all the time while the page was hidden
      onPointerMove: arrive,
      onPointerLeave: () => {
        setIsPointed(false);
      },
      onFocus: ({ target }: FocusEvent<HTMLElement>) => {
        setIsAtKeyboard(target.matches(':focus-visible'));
      },
      onBlur: ({ currentTarget, relatedTarget }: FocusEvent<HTMLElement>) => {
        if (!currentTarget.contains(relatedTarget)) setIsAtKeyboard(false);
      },
    },
  };
}
