import { useEffect, useRef, type RefObject } from 'react';
import { useSession } from '../session/context.ts';

/**
 * For the heading of a page. After a sign-in the form is gone, and the keyboard with it: a screen reader would say
 * nothing, and nobody who cannot see it would know that the page is there. So the heading takes the keyboard then, once.
 * Give the heading `tabIndex={-1}` too, and `outline-none`: nobody can do anything with it.
 */
export function useArrival(): RefObject<HTMLHeadingElement | null> {
  const { hasComeIn } = useSession();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    // whoever is at work on the page already is not called back
    if (hasComeIn() && document.activeElement === document.body) heading.current?.focus({ preventScroll: true });
  }, [hasComeIn]);
  return heading;
}
