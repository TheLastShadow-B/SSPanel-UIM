import { cn } from 'cn';
import type { ReactNode } from 'react';
import { useArrival } from './arrival.ts';
import { usePageTitle } from './page-title.ts';

/** The top of every page: its title and its main action. */
export function PageHeader({
  title,
  action,
  namedByMenu = false,
}: {
  readonly title: string;
  readonly action?: ReactNode;
  /** On a phone the menu under the thumb already names this page, so the title is only read out. */
  readonly namedByMenu?: boolean;
}) {
  usePageTitle(title);
  const heading = useArrival();
  return (
    <div
      className={cn('mb-8 flex min-h-12 flex-wrap items-center justify-between gap-4', namedByMenu && 'max-lg:sr-only')}
    >
      <h1 ref={heading} tabIndex={-1} className="min-w-0 text-lg font-bold outline-none">
        {title}
      </h1>
      {action}
    </div>
  );
}
