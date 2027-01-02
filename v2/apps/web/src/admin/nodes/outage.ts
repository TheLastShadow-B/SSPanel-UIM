import type { NodeRow } from './answers.ts';
import { isSilent } from './condition.ts';

/** So many nodes that stopped at nearly the same moment that something else than they is the likely cause. */
export interface Outage {
  readonly count: number;
  /** When the last of them was heard of, as the API writes it. */
  readonly lastCheckIn: string;
}

/** Each node checks in once a minute, so those that stop together were not heard of last at the same second. */
export const sameMoment = 90_000;
/** Two nodes can stop together by chance. */
const atLeast = 3;

/**
 * Whether more than half of the nodes that can check in stopped at nearly the same moment. Hidden nodes and those that
 * never checked in do not count. One that has been down for longer does not hide it, and is not among those counted.
 */
export function outageOf(rows: readonly NodeRow[]): Outage | null {
  const seen = rows.flatMap(({ visible, status }) =>
    visible && status.last_check_in !== null
      ? [{ isSilent: isSilent(status), text: status.last_check_in, time: Date.parse(status.last_check_in) }]
      : [],
  );
  const silent = seen.filter((one) => one.isSilent).sort((a, b) => a.time - b.time);
  let most: Outage | null = null;
  let begin = 0;
  for (const [end, { text, time }] of silent.entries()) {
    while (time - (silent[begin]?.time ?? time) > sameMoment) begin++;
    const count = end - begin + 1;
    if (count >= (most?.count ?? atLeast)) most = { count, lastCheckIn: text };
  }
  return most && most.count * 2 > seen.length ? most : null;
}
