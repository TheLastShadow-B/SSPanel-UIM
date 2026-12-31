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

/** The width from which a menu fits beside the page and an open item beside its list. The same as Tailwind's "lg". */
export const useWideScreen = (): boolean => useMedia('(width >= 64rem)');
