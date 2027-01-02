import { z } from 'zod';

const id = z.string().regex(/^[0-9]+$/);
export const waitingRow = z.object({
  id,
  kind: z.enum(['begin', 'end', 'reminder']),
  reply_to: id.nullable(),
  failures: z.int(),
  tried_at: z.int().nullable(),
  in_doubt: z.int().transform((value) => value !== 0),
  created_at: z.int(),
});
/** A message that is stored and has not gone out yet. */
export type Waiting = z.output<typeof waitingRow>;

/** How long a message waits by itself that Telegram refused, or whose answer was lost, so many times. Others go out. */
export const waitOfMessage = (failures: number): number => Math.min(60 * 2 ** (failures - 1), 3600);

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
    const { id: own, failures, tried_at } = message;
    const first = firstOf(message);
    const group = groups.get(first) ?? [];
    const isOver = !stillOpen.has(first) && group.some(({ kind }) => kind === 'end');
    const isGivenUp = (one: Waiting): boolean => isOver && one.kind !== 'end' && one.failures > 0;
    const place = group.indexOf(message);
    if (tried.has(own) || isGivenUp(message) || !group.slice(0, place).every(isGivenUp)) return false;
    // something newer waits for it, and it was not tried since
    const isWaitedFor = tried_at !== null && group.slice(place + 1).some(({ created_at }) => created_at > tried_at);
    return failures === 0 || isWaitedFor || isDue(tried_at, waitOfMessage(failures), now);
  });
}
