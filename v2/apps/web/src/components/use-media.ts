import { useSyncExternalStore } from 'react';

/** Whether a media query holds now. */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (changed) => {
      const media = matchMedia(query);
      media.addEventListener('change', changed);
      return () => {
        media.removeEventListener('change', changed);
      };
    },
    () => matchMedia(query).matches,
  );
}

/** The width from which a menu fits beside the page. The same as Tailwind's "lg". */
export const useWideScreen = (): boolean => useMedia('(width >= 64rem)');

/**
 * Whether an open item fits beside its list: the list keeps at least 440 pixels then, so that names can be told apart.
 * In rem these are the menu of the page with 14.5, its margins with 6, the item with 29, the list with 27.5, and a scroll
 * bar with at most 1.25. The flow `nodes-beside-or-over` measures it.
 */
export const useRoomBeside = (): boolean => useMedia('(width >= 78.25rem)');
