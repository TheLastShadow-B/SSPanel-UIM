import { useState, type ReactNode } from 'react';
import { isBusy } from '../../../api/ask-again.ts';
import { FailedState, LoadingRows } from '../../../components/states.tsx';
import { useLate } from '../../../components/use-late.ts';
import { useWording } from '../../wording/index.ts';
import type { Question } from './questions.ts';

/** An answer usually comes sooner than this. Nobody has to see, or to hear, that it was on its way. */
const usuallyWithin = 500;

/**
 * What was asked for, or what stands in its place: that it is on its way, or why it is not there. What is known stays
 * when the next question fails, and the sentence over the node says how old it is.
 */
export function Answer<T>({
  to,
  rows,
  failed,
  children,
}: {
  readonly to: Question<T>;
  /** About as many rows as there will be. */
  readonly rows: number;
  /** What could not be loaded, as the first half of a sentence. Or what to show instead of the usual. */
  readonly failed: string | ((error: unknown, retry: () => void) => ReactNode);
  readonly children: (value: T) => ReactNode;
}) {
  const words = useWording().nodes;
  const isLate = useLate(to.isLoading, usuallyWithin);
  const [last, setLast] = useState<unknown>(null);
  const [pressedAfter, setPressedAfter] = useState<unknown>(null);
  if (to.isError && to.error !== last) setLast(to.error);

  if (to.data) return children(to.data.value);
  // asked for again by itself: that it has failed stays there until more is known, and is not read out each time
  const isQuiet = to.errorUpdateCount > 0 && last !== pressedAfter && !isBusy(to.failureReason);
  const error = to.error ?? (isQuiet ? last : null);
  if (error !== null) {
    const retry = (): void => {
      setPressedAfter(error);
      void to.refetch();
    };
    return typeof failed === 'string' ? (
      <FailedState title={failed} error={error} onRetry={retry} />
    ) : (
      failed(error, retry)
    );
  }
  const note = isBusy(to.failureReason) ? words.busy : undefined;
  return isLate || note !== undefined ? <LoadingRows rows={rows} note={note} /> : null;
}
