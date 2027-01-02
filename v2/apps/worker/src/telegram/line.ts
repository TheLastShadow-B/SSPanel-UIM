import { z } from 'zod';

const id = z.string().regex(/^[0-9]+$/);
export const waitingRow = z.object({
  id,
  kind: z.enum(['begin', 'end', 'reminder']),
  reply_to: id.nullable(),
  failures: z.int(),
  tried_at: z.int().nullable(),
  wait_s: z.int(),
  doubt_since: z.int().nullable(),
  hurried_at: z
    .string()
    .regex(/^([0-9]+(,[0-9]+)*)?$/)
    .transform((list) => (list === '' ? [] : list.split(',').map(Number))),
  created_at: z.int(),
});
/** A message that is stored and has not gone out yet. */
export type Waiting = z.output<typeof waitingRow>;

const hour = 3600;

/**
 * How long a message waits by itself that failed so many times, while others go out: twice as long each time, and an
 * hour at most. `inDoubtFor`: for so long nobody has known whether Telegram took it. Each further try can be one more
 * copy then. During the first hour it is tried every ten minutes all the same, so that it is not late after a short
 * trouble, and afterwards once an hour.
 */
export function waitOfMessage(failures: number, inDoubtFor?: number): number {
  if (inDoubtFor !== undefined && inDoubtFor >= hour) return hour;
  return Math.min(60 * 2 ** (failures - 1), inDoubtFor === undefined ? hour : 600);
}

/** What shows that Telegram answers again makes a message in doubt wait no longer than this after it was tried last. */
const shortWait = 120;
/** So often within an hour. What comes and goes would bring the same message again and again otherwise. */
const hurriesInAnHour = 3;

/** A message in doubt when Telegram answers again. Undefined: it goes on waiting as it does. */
export function hurry(
  { tried_at, wait_s, hurried_at }: Waiting,
  now: number,
): Pick<Waiting, 'wait_s' | 'hurried_at'> | undefined {
  if (tried_at === null || isDue(tried_at, wait_s, now)) return undefined;
  const due = Math.max(now, tried_at + shortWait);
  if (isDue(tried_at, wait_s, due)) return undefined;
  const before = hurried_at.filter((at) => at <= due && due - at < hour);
  return before.length < hurriesInAnHour ? { wait_s: shortWait, hurried_at: [...before, due] } : undefined;
}

/** Whether it is time again. A try that lies ahead is from before the clock was set back, and holds up nothing. */
export const isDue = (triedAt: number | null, wait: number, now: number): boolean =>
  triedAt === null || triedAt > now || now - triedAt >= wait;

/** The message that told of the faults first which this one is about: an end and a reminder answer it. */
export const firstOf = ({ id: own, kind, reply_to }: Waiting): string => (kind === 'begin' ? own : (reply_to ?? own));

/**
 * The message to send now, the oldest first. Those about the same faults keep their order, because the last one that
 * arrives is what the operator believes: each waits for those before it. There is one exception. When nothing of it is
 * broken any more, the end tells everything, and overtakes what failed before it, which is not sent any more then.
 *
 * `stillOpen`: the first messages of faults that are open. `tried`: what was tried just now.
 */
export function nextOf(
  messages: readonly Waiting[],
  {
    stillOpen,
    tried,
    now,
  }: { readonly stillOpen: ReadonlySet<string>; readonly tried: ReadonlySet<string>; readonly now: number },
): Waiting | undefined {
  const groups = Map.groupBy(messages, firstOf);
  return messages.find((message) => {
    const { id: own, failures, tried_at, wait_s } = message;
    const first = firstOf(message);
    const group = groups.get(first) ?? [];
    const isOver = !stillOpen.has(first) && group.some(({ kind }) => kind === 'end');
    const isGivenUp = (one: Waiting): boolean => isOver && one.kind !== 'end' && one.failures > 0;
    const place = group.indexOf(message);
    if (tried.has(own) || isGivenUp(message) || !group.slice(0, place).every(isGivenUp)) return false;
    // something newer waits for it, and it was not tried since
    const isWaitedFor = tried_at !== null && group.slice(place + 1).some(({ created_at }) => created_at > tried_at);
    return failures === 0 || isWaitedFor || isDue(tried_at, wait_s, now);
  });
}
