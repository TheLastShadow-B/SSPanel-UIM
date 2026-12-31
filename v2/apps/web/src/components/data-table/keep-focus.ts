/**
 * Gives the focus to something in a long list that may not be on the page yet, or that is still there from before the
 * list moved and goes away in a moment. It is done once that has kept the focus for some frames, and gives up when the
 * person goes somewhere else or after some seconds. What comes back ends it at once.
 */
export function keepFocus(find: () => Element | null | undefined, scrollThere: () => void): () => void {
  const before = document.activeElement;
  const end = performance.now() + 5000;
  let ended = false;
  let missed = 0;
  let stayed = 0;
  const look = (): void => {
    if (ended || performance.now() > end) return;
    const target = find();
    const now = document.activeElement;
    if (now !== target && now !== before && now !== document.body) return;
    const box = target?.getBoundingClientRect();
    if (target instanceof HTMLElement && box && box.bottom > 0 && box.top < window.innerHeight) {
      if (now === target) stayed++;
      else {
        stayed = 0;
        target.focus({ preventScroll: true });
      }
    } else {
      stayed = 0;
      if (++missed % 10 === 0) scrollThere();
    }
    if (stayed < 5) requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
  return () => {
    ended = true;
  };
}
