import { useLayoutEffect, useState, type RefObject } from 'react';

export interface Place {
  /** Where the element begins, in pixels from the top of the page. */
  readonly top: number;
  /** How wide it is itself, in pixels. */
  readonly width: number;
  /** How wide the part of the page is that it stands in. What the element looks like does not change that. */
  readonly room: number;
  /** How many pixels a rem has. */
  readonly rem: number;
}

const isSame = (a: Place, b: Place): boolean =>
  a.top === b.top && a.width === b.width && a.room === b.room && a.rem === b.rem;

/** Where an element stands on the page and how wide it is. Follows every change of the page around it. */
export function usePlace(element: RefObject<HTMLElement | null>): Place {
  // Nothing is wider than the window. A phone that gets a table to see first makes its window larger for that, and how
  // far to scroll is then reckoned with a window that is not there any more.
  const [place, setPlace] = useState<Place>(() => ({
    top: 0,
    width: window.innerWidth,
    room: window.innerWidth,
    rem: 16,
  }));
  useLayoutEffect(() => {
    const found = element.current;
    if (!found) return;
    const look = (): void => {
      const box = found.getBoundingClientRect();
      if (box.width === 0) return;
      const next = {
        top: Math.round(box.top + window.scrollY),
        width: Math.round(box.width),
        room: Math.round((found.parentElement ?? found).getBoundingClientRect().width),
        rem: Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
      };
      setPlace((now) => (isSame(now, next) ? now : next));
    };
    look();
    const watcher = new ResizeObserver(look);
    watcher.observe(found);
    // something above can grow without changing this element
    watcher.observe(document.body);
    return () => {
      watcher.disconnect();
    };
  }, [element]);
  return place;
}
