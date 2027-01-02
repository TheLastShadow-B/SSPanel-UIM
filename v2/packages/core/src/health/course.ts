import { beginningsInAnHour, isAhead, times } from './times.ts';
import type { Judgement } from './diagnosis.ts';

/** How far an open fault is from its end. */
export interface Course {
  /** It comes and goes, and ends only after a quiet hour. */
  readonly unstable: boolean;
  /** The first good round after the last bad one, by what was new in it; null while there is none. */
  readonly goodNews: number | null;
  /** Since when it has been good. */
  readonly goodAt: number | null;
}

/**
 * Goes on with an open fault. Two good rounds end it, each with news of its own, when a minute lies between the first
 * good result and the last one. Only results count for that, and not the time that has passed: it may have failed again
 * since the last one, and nobody knows it yet. The end is the time of the first. One that comes and goes has to be good
 * for an hour. What is not known is not good: it begins the count anew.
 */
export function follow(
  { unstable, goodNews, goodAt }: Course,
  judgement: Pick<Judgement, 'state'> & { readonly news?: number; readonly at?: number; readonly until?: number },
  now: number,
): { readonly goodNews: number | null; readonly goodAt: number | null; readonly endedAt: number | null } {
  const { state, news, at, until } = judgement;
  if (state === 'waiting') return { goodNews, goodAt, endedAt: null };
  if (state !== 'gone' || news === undefined || at === undefined || until === undefined)
    return { goodNews: null, goodAt: null, endedAt: null };
  if (goodNews === null || goodAt === null || isAhead(goodAt, now)) {
    return { goodNews: news, goodAt: Math.min(at, now), endedAt: null };
  }
  const isOver = unstable ? now - goodAt >= times.hour : news !== goodNews && until - goodAt >= times.steady;
  return { goodNews, goodAt, endedAt: isOver ? goodAt : null };
}

/** Whether a fault that begins now comes and goes, by when those before it about the same thing began. */
export const isUnstable = (begun: readonly number[], now: number): boolean =>
  begun.filter((at) => at <= now && now - at < times.hour).length >= beginningsInAnHour;

/** Whether the operator is to hear again of a fault that is still open. Nobody is reminded of what they were not told. */
export function isReminderDue(
  { toldAt, remindedAt }: { readonly toldAt: number | null; readonly remindedAt: number | null },
  now: number,
): boolean {
  if (toldAt === null) return false;
  return remindedAt === null ? now - toldAt >= times.firstReminder : now - remindedAt >= times.nextReminder;
}

/** Until when the operator does not want to hear about something. It always has an end. */
export interface Mute {
  readonly subject: string;
  readonly from: number;
  readonly until: number;
}

interface Mutable {
  readonly subject: string;
  readonly affected: readonly number[];
}

/** Until when nothing is told about a fault: it, or every node that it affects, is muted. Undefined: it is not muted. */
export function mutedUntil({ subject, affected }: Mutable, mutes: readonly Mute[], now: number): number | undefined {
  const ends = new Map<string, number>();
  for (const mute of mutes) {
    if (mute.from <= now && now < mute.until) {
      ends.set(mute.subject, Math.max(mute.until, ends.get(mute.subject) ?? 0));
    }
  }
  const ofNodes = affected.map((node) => ends.get(`node:${node}`) ?? 0);
  const end = Math.max(ends.get(subject) ?? 0, ofNodes.length > 0 ? Math.min(...ofNodes) : 0);
  return end > now ? end : undefined;
}

export const isMuted = (fault: Mutable, mutes: readonly Mute[], now: number): boolean =>
  mutedUntil(fault, mutes, now) !== undefined;
