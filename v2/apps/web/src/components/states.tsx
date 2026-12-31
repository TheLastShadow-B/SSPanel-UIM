import { InboxIcon, TriangleAlertIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '../ui/button.tsx';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '../ui/empty.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import { problemText } from './problem-text.ts';
import { useComponentWording } from './wording.ts';

/** There is nothing, and that is no fault. Says why, and what to do about it. */
export function EmptyState({
  title,
  help,
  action,
}: {
  readonly title: string;
  readonly help?: string;
  readonly action?: ReactNode;
}) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <InboxIcon aria-hidden />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        {help !== undefined && <EmptyDescription>{help}</EmptyDescription>}
      </EmptyHeader>
      {action !== undefined && <EmptyContent>{action}</EmptyContent>}
    </Empty>
  );
}

/** It could not be loaded. Never looks like "there is nothing". */
export function FailedState({
  title,
  error,
  onRetry,
}: {
  readonly title: string;
  readonly error: unknown;
  readonly onRetry: () => void;
}) {
  const wording = useComponentWording();
  return (
    <Empty role="alert">
      <EmptyHeader>
        <EmptyMedia variant="icon" className="text-down">
          <TriangleAlertIcon aria-hidden />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{problemText(error, wording)}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" onClick={onRetry}>
          {wording.retry}
        </Button>
      </EmptyContent>
    </Empty>
  );
}

/** Rows that are on their way, as high as the real ones, so nothing jumps when they arrive. */
export function LoadingRows({ rows = 5 }: { readonly rows?: number }) {
  const wording = useComponentWording();
  return (
    <div role="status" className="flex flex-col">
      <span className="sr-only">{wording.loading}</span>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex h-11 items-center gap-4 border-b last:border-b-0">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-4 w-16" />
          <Skeleton className="ml-auto h-4 w-20" />
        </div>
      ))}
    </div>
  );
}
