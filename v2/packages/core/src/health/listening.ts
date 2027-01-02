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
  /**
   * Since when nobody who falls silent would be noticed, because the listening begins anew before it has lasted long
   * enough; 0 when it has.
   */
  readonly deafSince: number;
}

/** What a round of the worker makes of it. `checkIns`: the last one of each node that has ever checked in. */
export function listen(
  before: Listening,
  { now, checkIns }: { readonly now: number; readonly checkIns: readonly number[] },
): Listening {
  const isBroken = before.roundAt === 0 || isAhead(before.roundAt, now) || now - before.roundAt > times.gap;
  const deafSince = before.deafSince === 0 || isAhead(before.deafSince, now) ? now : before.deafSince;
  if (isBroken) return { roundAt: now, since: now, nodesSince: now, deafSince };
  const newest = checkIns.reduce((last, at) => (isAhead(at, now) ? last : Math.max(last, at)), before.since);
  const nodesSince = now - newest >= times.quiet ? 0 : before.nodesSince === 0 ? now : before.nodesSince;
  const isStillDeaf = before.deafSince !== 0 && now - before.since < times.silence;
  return { roundAt: now, since: before.since, nodesSince, deafSince: isStillDeaf ? deafSince : 0 };
}

/** Whether silence could not be judged for so long that somebody has to know it. */
export const isDeaf = ({ deafSince }: Pick<Listening, 'deafSince'>, now: number): boolean =>
  deafSince !== 0 && !isAhead(deafSince, now) && now - deafSince >= times.deaf;

/** Since when a watcher speaks without falling silent, by the clock alone; 0 while it is silent. */
export function awakeSince(
  before: number,
  { heardAt, now }: { readonly heardAt: number; readonly now: number },
): number {
  if (heardAt === 0 || isAhead(heardAt, now) || now - heardAt >= times.silence) return 0;
  return before === 0 || isAhead(before, now) ? now : before;
}

/** From when on the silence counts of somebody who was heard at `at`. */
export const lastHeard = (at: number, since: number, now: number): number =>
  isAhead(at, now) ? since : Math.max(at, since);
