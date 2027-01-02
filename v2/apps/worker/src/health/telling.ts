import { healthTimes, isMuted, isReminderDue, type Judgement } from '@panel/core';
import type { Unit } from '@panel/db';
import { z } from 'zod';
import { rowId, type EndedFault, type Facts, type OpenFault } from './reading.ts';
import * as words from './words.zh.ts';

/** What has happened in a round, and around what. */
export interface News {
  readonly left: readonly { readonly fault: OpenFault; readonly judgement: Judgement }[];
  readonly ended: readonly Ended[];
  /** Something else may be found very soon. */
  readonly isSettling: boolean;
  readonly facts: Facts;
  readonly now: number;
  readonly zone: string;
}

/** A fault that ended in this round. */
export interface Ended extends EndedFault {
  /** The fault that explains it, when that is the reason. */
  readonly takenInBy: string | undefined;
}

/**
 * What breaks at the same moment is found bit by bit, because every watcher needs a minute to come round and every node
 * checks in once a minute. So a message waits for the rest, if there is any, until the first thing failed so long ago.
 * With the round that comes after it, the operator still hears of it within 90 seconds.
 */
const patience = ({ place }: OpenFault): number =>
  place === 'watcher' || place === 'panel' ? healthTimes.silence + healthTimes.round : healthTimes.round;
/** What works again is found in the same way. Counted from when it began to work, because two rounds are needed. */
const patienceAtTheEnd = 180;

const sentRow = z.object({ id: rowId, sent_at: z.int().nullable() });
type Some<T> = readonly [T, ...T[]];
const isSome = <T>(items: readonly T[]): items is Some<T> => items.length > 0;
const kindOf = ({ subject }: OpenFault): string => subject.split(':')[0] ?? '';

const told = (fault: OpenFault, { nodes, watchers }: Facts): words.Told => {
  const kind = kindOf(fault);
  // the name that it has now, or had when the fault began
  const named = kind === 'node' ? nodes : kind === 'watcher' ? watchers : [];
  const current = named.find(({ id }) => fault.subject === `${kind}:${id}`)?.name;
  const { place, unstable, detail, beganAt, affected } = fault;
  return { place, kind, name: current ?? fault.name, unstable, detail, beganAt, affected: [...affected.values()] };
};

/** How many customers used one of these nodes in the last hour. */
async function customersOf(db: Unit, nodes: readonly number[], now: number): Promise<number> {
  if (nodes.length === 0) return 0;
  const { customers } = await db
    .selectFrom('online_log')
    .select((row) => row.fn.count('user_id').distinct().as('customers'))
    .where('node_id', 'in', nodes)
    .where('last_time', '>', now - healthTimes.hour)
    .executeTakeFirstOrThrow();
  return z.coerce.number().int().parse(customers);
}

async function store(
  db: Unit,
  message: { readonly kind: 'begin' | 'end' | 'reminder'; readonly body: string; readonly reply_to: string | null },
  now: number,
): Promise<string> {
  const { insertId } = await db
    .insertInto('health_message')
    .values({ ...message, created_at: now })
    .executeTakeFirstOrThrow();
  return rowId.parse(String(insertId));
}

/** Which faults share a message: those that are the same kind of trouble and begin in the same round. */
const sortOf = (fault: OpenFault): string =>
  [fault.place, kindOf(fault), fault.unstable, fault.detail.silent === true].join('/');

/** Stores what the operator is to hear, in the transaction in which it happens. It is sent afterwards. */
export async function storeMessages(db: Unit, { left, ended, isSettling, facts, now, zone }: News): Promise<void> {
  const isSilent = (fault: OpenFault): boolean =>
    isMuted({ subject: fault.subject, affected: [...fault.affected.keys()] }, facts.mutes, now);
  const open = left.filter(({ fault }) => !isSilent(fault));
  const watchers = new Map(facts.watchers.map(({ id, name }) => [id, name]));
  const silent = new Set(left.flatMap(({ fault }) => (fault.detail.silent === true ? [fault.subject] : [])));
  const isBlind = facts.watchers.every(({ id }) => silent.has(`watcher:${id}`));

  // what was told about and is over, or is not there any more; that another fault explains it says the one of that
  const over = ended.filter(
    ({ fault, reason }) => fault.messageId !== null && reason !== 'taken_in' && !isSilent(fault),
  );
  const ends = [...facts.untold, ...over];
  for (const [message, group] of Map.groupBy(ends, ({ fault }) => fault.messageId)) {
    const faults = group.flatMap(({ fault, reason, endedAt }) =>
      reason === 'taken_in' ? [] : [{ ...told(fault, facts), reason, endedAt }],
    );
    const others = left.filter(({ fault }) => fault.messageId === message).map(({ fault }) => fault);
    if (!isSome(faults)) continue;
    const first = Math.min(...faults.map(({ endedAt }) => endedAt));
    const isMoreToCome = others.some(({ unstable, goodNews }) => !unstable && goodNews !== null);
    const waits = isMoreToCome && first <= now && now - first < patienceAtTheEnd;
    if (!waits) {
      const body = words.ended(
        faults,
        others.map((fault) => told(fault, facts)),
        zone,
      );
      await store(db, { kind: 'end', body, reply_to: message }, now);
    }
    await db
      .updateTable('health_fault')
      .set({ end_told: waits ? 0 : 1 })
      .where(
        'id',
        'in',
        group.map(({ fault }) => fault.id),
      )
      .execute();
  }

  // every node works while a page does not come, so nobody has to do anything about a page
  const untold = open
    .filter(({ fault }) => fault.messageId === null && fault.place !== 'page')
    .map(({ fault }) => fault);
  for (const group of Map.groupBy(untold, sortOf).values()) {
    const isEarly = group.every((fault) => fault.beganAt <= now && now - fault.beganAt < patience(fault));
    if (isSettling && isEarly) continue;
    const faults = group.map((fault) => told(fault, facts));
    if (!isSome(faults)) continue;
    const ids = group.map(({ id }) => id);
    const nodes = [...new Set(group.flatMap(({ affected }) => [...affected.keys()]))];
    const body = words.began(faults, { zone, watchers, isBlind, customers: await customersOf(db, nodes, now) });
    // it goes on with what the operator knows already about the faults that it explains
    const explained = ended.filter(({ takenInBy }) => takenInBy !== undefined && ids.includes(takenInBy));
    const [first = null] = explained.flatMap(({ fault }) => fault.messageId ?? []);
    const id = await store(db, { kind: 'begin', body, reply_to: first }, now);
    await db.updateTable('health_fault').set({ message_id: id }).where('id', 'in', ids).execute();
  }

  const known = open.filter(({ fault }) => fault.messageId !== null);
  const messages = [...new Set(known.flatMap(({ fault }) => fault.messageId ?? []))];
  if (messages.length === 0) return;
  const rows = await db.selectFrom('health_message').select(['id', 'sent_at']).where('id', 'in', messages).execute();
  const sentAt = new Map(rows.map((row) => sentRow.parse(row)).map(({ id, sent_at }) => [id, sent_at]));
  for (const [message, group] of Map.groupBy(known, ({ fault }) => fault.messageId)) {
    if (message === null) continue;
    const reminders = group.flatMap(({ fault }) => fault.remindedAt ?? []);
    const remindedAt = reminders.length > 0 ? Math.max(...reminders) : null;
    if (!isReminderDue({ toldAt: sentAt.get(message) ?? null, remindedAt }, now)) continue;
    const faults = group.map(({ fault }) => told(fault, facts));
    const unknown = group
      .filter(({ judgement }) => judgement.state === 'unknown')
      .map(({ fault }) => told(fault, facts));
    if (!isSome(faults)) continue;
    await store(db, { kind: 'reminder', body: words.reminded(faults, unknown, now, zone), reply_to: message }, now);
    await db
      .updateTable('health_fault')
      .set({ reminded_at: now })
      .where(
        'id',
        'in',
        group.map(({ fault }) => fault.id),
      )
      .execute();
  }
}
