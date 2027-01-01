import { Ago } from '../../components/ago.tsx';
import { fullTime, momentIn, offsetOf } from '../../components/time.ts';
import { useNow } from '../../components/use-now.ts';
import { useComponentWording } from '../../components/wording.ts';
import { ApiProblem } from '../../api/problem.ts';
import { Button } from '../../ui/button.tsx';
import { cn } from 'cn';
import { useWording } from '../wording/index.ts';
import type { Node } from './condition.ts';
import { isBusy, isSignedOut } from './use-nodes.ts';

/** A server that asks for a moment is no fault, and nobody has to hear of it before this. */
const silentFor = 60_000;

/** How far the panel's zone is from UTC. Every time that the API writes says so; before there is one, the browser has to do. */
const zoneOf = (nodes: readonly Node[], at: number): number => {
  const time = nodes.find(({ status }) => status.last_check_in !== null)?.status.last_check_in;
  return (time ? offsetOf(time) : null) ?? -new Date(at).getTimezoneOffset();
};

/** When a node was last heard of. */
export const CheckIn = ({ time }: { readonly time: string }) => <Ago since={Date.parse(time)} full={fullTime(time)} />;

/**
 * Says since when what the page shows is old, or that it waits for the nodes. It floats, so that no row moves when it
 * comes and goes, and it can be seen wherever the list is scrolled to.
 */
export function Freshness({
  nodes,
  at,
  error,
  onSignIn,
  className,
}: {
  readonly nodes: readonly Node[];
  /** When the last answer came. */
  readonly at: number;
  readonly error: unknown;
  readonly onSignIn: () => void;
  readonly className?: string;
}) {
  const words = useWording().nodes.freshness;
  const { signIn } = useComponentWording();
  const now = useNow(5000);
  const isOld = error !== null && (!isBusy(error) || now - at >= silentFor);
  const isWaiting = !isOld && nodes.some((node) => node.isAwaited);
  const why = isSignedOut(error)
    ? words.signedOut
    : isBusy(error)
      ? words.busy
      : error instanceof ApiProblem && error.status === 0
        ? words.away
        : words.failed;
  return (
    <div
      role="group"
      aria-label={words.name}
      className={cn(
        'sticky bottom-[calc(var(--bottom-menu,0px)+1rem)] z-30 mx-auto w-fit max-w-full rounded-xl text-sm',
        (isOld || isWaiting) && 'bg-popover px-4 shadow-float',
        className,
      )}
    >
      <p role="status" className="flex flex-wrap items-center">
        {isWaiting && <span className="flex min-h-12 items-center">{words.waiting}</span>}
        {isOld && (
          <>
            {why}
            <span aria-live="off" className="px-1 font-medium">
              <Ago since={at} full={momentIn(at, zoneOf(nodes, at))} />
            </span>
            {words.end}
            {isSignedOut(error) && (
              <Button variant="link" className="h-12 px-2" onClick={onSignIn}>
                {signIn.again}
              </Button>
            )}
          </>
        )}
      </p>
    </div>
  );
}
