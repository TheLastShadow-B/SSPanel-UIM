import type { ReactNode } from 'react';
import { useArrival } from './arrival.ts';
import { usePageTitle } from './page-title.ts';
import { panelName } from './panel-name.ts';

/**
 * What stands in place of the whole page while nobody can use it: the panel's name, and below it one thing to do. It
 * begins at the top and not in the middle, so nothing moves when a message appears, and a phone's keyboard hides nothing.
 */
export function Alone({ title, children }: { readonly title?: string; readonly children: ReactNode }) {
  usePageTitle(title);
  const heading = useArrival();
  return (
    <main className="mx-auto flex w-full max-w-sm flex-col gap-8 px-6 pt-12 pb-12 lg:max-w-88 lg:px-0 lg:pt-48">
      <h1 ref={heading} tabIndex={-1} className="text-lg font-bold wrap-anywhere outline-none">
        {panelName()}
      </h1>
      {children}
    </main>
  );
}
