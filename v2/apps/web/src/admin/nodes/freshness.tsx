import { Ago, agoText } from '../../components/ago.tsx';
import { fullTime } from '../../components/time.ts';
import { useLate } from '../../components/use-late.ts';
import { useNow } from '../../components/use-now.ts';
import { useComponentWording } from '../../components/wording.ts';
import { isBusy, isSignedOut } from '../../api/ask-again.ts';
import { ApiProblem } from '../../api/problem.ts';
import { Button } from '../../ui/button.tsx';
import { cn } from 'cn';
import type { ReactNode } from 'react';
import { useWording } from '../wording/index.ts';
import type { Node } from './condition.ts';
import { oldestOf, type Asked } from './one/how-old.ts';

/** An answer usually comes sooner than this, and then nobody has to hear that it was on its way. */
const usuallyWithin = 500;

/** When a node was last heard of. */
export const CheckIn = ({ time }: { readonly time: string }) => <Ago since={Date.parse(time)} full={fullTime(time)} />;

/**
 * Says since when what the page shows is old, or that it waits for the nodes. It floats, so that no row moves when it
 * comes and goes, and it can be seen wherever the list is scrolled to.
 */
export function Freshness({
  name,
  nodes,
  asked,
  isSigningIn,
  onSignIn,
  note,
  className,
}: {
  /** What this place is called, where there is another one. */
  readonly name?: string;
  readonly nodes: readonly Node[];
  /** All that is shown here and has to be new. The sentence is about one of them: see `oldestOf`. */
  readonly asked: readonly Asked[];
  /** No question is on its way: they wait for somebody to sign in again, in a window that has all that is needed. */
  readonly isSigningIn: boolean;
  readonly onSignIn: () => void;
  /** What else has to be seen from everywhere, where it has no place of its own. It stands first. */
  readonly note?: ReactNode;
  readonly className?: string;
}) {
  const words = useWording().nodes.freshness;
  const wording = useComponentWording();
  const now = useNow(1000);
  const isAsking = asked.some((one) => one.isAsking && one.error === null);
  // the time in the window does not count: once it is closed without signing in, nothing is on its way either
  const isLate = useLate(isAsking && !isSigningIn, usuallyWithin);
  const old = oldestOf(asked, now, { isLate, isSigningIn });
  const isWaiting = !old && nodes.some((node) => node.isAwaited);
  const hasWords = old !== undefined || isWaiting;
  const error = old?.error ?? null;
  const why =
    isSigningIn || isSignedOut(error)
      ? words.signedOut
      : error === null
        ? words.asking
        : isBusy(error)
          ? words.busy
          : error instanceof ApiProblem && error.status === 0
            ? words.away
            : words.failed;
  return (
    <div
      role="group"
      aria-label={name ?? words.name}
      className={cn(
        'sticky bottom-[calc(var(--bottom-menu,0px)+1rem)] z-30 mx-auto w-fit max-w-full rounded-xl text-sm',
        (hasWords || note) && 'bg-popover px-4 shadow-float',
        className,
      )}
    >
      {note && <div className={cn('pt-3', !hasWords && 'pb-3')}>{note}</div>}
      <p role="status" className={cn('flex flex-wrap items-center', hasWords && 'min-h-12')}>
        {isWaiting && words.waiting}
        {old && (
          <>
            <span>
              {why}
              <span aria-live="off" className="px-1 font-medium">
                {agoText(now - old.at, wording)}
              </span>
              {words.end}
            </span>
            {isSignedOut(error) && !isSigningIn && (
              <Button variant="link" className="h-12 px-2" onClick={onSignIn}>
                {wording.signIn.again}
              </Button>
            )}
          </>
        )}
      </p>
    </div>
  );
}
