import { useLayoutEffect, useState, type RefObject } from 'react';

/** Where an element stands on the page and how wide it is. Follows every change of the page around it. */
export function usePlace(element: RefObject<HTMLElement | null>): { readonly top: number; readonly width: number } {
  const [place, setPlace] = useState({ top: 0, width: 1024 });
  useLayoutEffect(() => {
    const found = element.current;
    if (!found) return;
    const look = (): void => {
      const box = found.getBoundingClientRect();
      const top = Math.round(box.top + window.scrollY);
      const width = Math.round(box.width);
      if (width > 0) setPlace((now) => (now.top === top && now.width === width ? now : { top, width }));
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
