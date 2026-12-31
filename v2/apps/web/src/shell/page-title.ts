import { useEffect } from 'react';
import { panelName } from './panel-name.ts';

/** What the browser writes on the tab: what this is, and the panel's name. */
export function usePageTitle(title?: string): void {
  useEffect(() => {
    document.title = [title, panelName()].filter(Boolean).join(' · ');
  }, [title]);
}
