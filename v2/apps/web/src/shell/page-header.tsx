import { useEffect, type ReactNode } from 'react';
import { panelName } from './panel-name.ts';

/** The top of every page: its title, one line about it, and its main button. */
export function PageHeader({
  title,
  summary,
  action,
}: {
  readonly title: string;
  readonly summary?: ReactNode;
  readonly action?: ReactNode;
}) {
  useEffect(() => {
    document.title = [title, panelName()].filter(Boolean).join(' · ');
  }, [title]);
  return (
    <div className="mb-5 flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight lg:text-2xl">{title}</h1>
        {summary !== undefined && <p className="mt-1 text-sm text-muted-foreground">{summary}</p>}
      </div>
      {action !== undefined && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </div>
  );
}
