import { isAhead, times } from './times.ts';

/**
 * Since when somebody who falls silent would have been noticed. The silence of nodes and watchers counts from there
 * at the earliest: while the worker or the database was away, or the clock jumped, nobody could be heard.
 */
export interface Listening {
  /** The last round of the worker; 0 when there was none. */
  readonly roundAt: number;
  /** Since when the rounds of the worker follow each other without a gap. */
  readonly since: number;
  /** Since when nodes have checked in again after all of them were silent; 0 while they are. */
  readonly nodesSince: number;
}

/** What a round of the worker makes of it. `checkIns`: the last one of each node that has ever checked in. */
export function listen(
  before: Listening,
  { now, checkIns }: { readonly now: number; readonly checkIns: readonly number[] },
): Listening {
  const isBroken = before.roundAt === 0 || isAhead(before.roundAt, now) || now - before.roundAt > times.round;
  if (isBroken) return { roundAt: now, since: now, nodesSince: now };
  const newest = checkIns.reduce((last, at) => (isAhead(at, now) ? last : Math.max(last, at)), before.since);
  const nodesSince = now - newest >= times.quiet ? 0 : before.nodesSince === 0 ? now : before.nodesSince;
  return { roundAt: now, since: before.since, nodesSince };
}

/** From when on the silence counts of somebody who was heard at `at`. */
export const lastHeard = (at: number, since: number, now: number): number =>
  isAhead(at, now) ? since : Math.max(at, since);
