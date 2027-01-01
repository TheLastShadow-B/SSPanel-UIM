import type { ReactNode } from 'react';
import AlertTriangle from 'reicon-react/icons/AlertTriangle';
import { failedWith } from '../api/problem.ts';
import { Button } from '../ui/button.tsx';
import { Empty, EmptyTitle } from '../ui/empty.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import { Icon } from './icon.tsx';
import { problemText } from './problem-text.ts';
import { useComponentWording } from './wording.ts';

/** There is nothing, and that is no fault. One sentence, and what to do about it. */
export function EmptyState({ title, action }: { readonly title: string; readonly action?: ReactNode }) {
  return (
    <Empty>
      <EmptyTitle className="text-muted-foreground">{title}</EmptyTitle>
      {action}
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
  // trying again asks to sign in again
  const isOver = failedWith(error, 'not_signed_in');
  return (
    <Empty role="alert">
      <div className="flex flex-col items-center gap-2">
        <Icon of={AlertTriangle} />
        <EmptyTitle className="font-medium">
          {/* when it takes two lines, it breaks between what happened and why */}
          <span className="inline-block">{wording.failed(title)}</span>
          <span className="inline-block">{isOver ? wording.signIn.over : problemText(error, wording)}</span>
        </EmptyTitle>
      </div>
      <Button variant="secondary" onClick={onRetry}>
        {isOver ? wording.signIn.again : wording.retry}
      </Button>
    </Empty>
  );
}

/** Rows that are on their way, as high as the real ones, so nothing jumps when they arrive. */
export function LoadingRows({
  rows = 5,
  note,
}: {
  readonly rows?: number;
  /** Why it takes so long, when there is something to say about it. */
  readonly note?: string | undefined;
}) {
  const wording = useComponentWording();
  return (
    <div role="status" className="flex flex-col">
      {note === undefined ? <span className="sr-only">{wording.loading}</span> : <p className="text-sm">{note}</p>}
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex h-13 items-center gap-6">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-4 w-16" />
          <Skeleton className="ml-auto h-4 w-20" />
        </div>
      ))}
    </div>
  );
}
