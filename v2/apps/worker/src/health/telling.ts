import { healthTimes, isMuted, isReminderDue, type Judgement } from '@panel/core';
import type { Unit } from '@panel/db';
import { z } from 'zod';
import type { Missed } from '../unheard.ts';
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
 * What breaks at the same moment is found bit by bit, because the watchers and the check-ins come round one after the
 * other. So a message waits for the rest, if there is any, until the first thing failed so long ago. That somebody has
 * fallen silent is only known after three minutes.
 */
const patience = ({ place, detail }: OpenFault): number =>
  place === 'panel' || detail.trouble === 'silent' || detail.trouble === 'idle'
    ? healthTimes.silence + healthTimes.checkIn
    : healthTimes.wait;
/** What works again is found in the same way. Counted from when it began to work, and a minute of that is needed. */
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
  const isInChina = fault.subject === 'watchers:china';
  return {
    place,
    kind,
    isInChina,
    name: current ?? fault.name,
    unstable,
    detail,
    beganAt,
    affected: [...affected.values()],
  };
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
  [fault.place, kindOf(fault), fault.unstable, fault.detail.trouble].join('/');

const idsOf = (faults: readonly { readonly id: string }[]): string[] => faults.map(({ id }) => id);
const isSilent = (fault: OpenFault, { facts, now }: News): boolean =>
  isMuted({ subject: fault.subject, affected: [...fault.affected.keys()] }, facts.mutes, now);

/**
 * What was told about and is over, or is not there any more, also while it is muted: a mute keeps new messages away, and
 * not the answer to one that was sent. That another fault explains it says the one of that.
 */
const endsToTell = ({ ended }: News): readonly EndedFault[] =>
  ended.filter(({ fault, reason }) => fault.messageId !== null && reason !== 'taken_in');

/** The open faults of which nobody was told and somebody should be now. Each group is one message. */
function beginsToTell(news: News): readonly Some<OpenFault>[] {
  const { left, isSettling, now } = news;
  // every node works while a page does not come, so nobody has to do anything about a page
  const untold = left
    .map(({ fault }) => fault)
    .filter((fault) => fault.messageId === null && fault.place !== 'page' && !isSilent(fault, news));
  return [...Map.groupBy(untold, sortOf).values()].flatMap((group) => {
    const isEarly = group.every((fault) => fault.beganAt <= now && now - fault.beganAt < patience(fault));
    return (isSettling && isEarly) || !isSome(group) ? [] : [group];
  });
}

/**
 * The open faults of which the operator was told so long ago that they have to hear of them again. By message. Nobody
 * has to be reminded of a watcher that they have switched off, which ends by itself, or of what nobody sees for now, or
 * of what has just begun to work.
 */
async function remindersToTell(db: Unit, news: News): Promise<readonly [string, Some<News['left'][number]>][]> {
  const known = news.left.filter(
    ({ fault, judgement }) =>
      fault.messageId !== null &&
      kindOf(fault) !== 'watchers' &&
      judgement.state !== 'unseen' &&
      (fault.unstable || fault.goodNews === null) &&
      !isSilent(fault, news),
  );
  const messages = [...new Set(known.flatMap(({ fault }) => fault.messageId ?? []))];
  if (messages.length === 0) return [];
  const rows = await db.selectFrom('health_message').select(['id', 'sent_at']).where('id', 'in', messages).execute();
  const sentAt = new Map(rows.map((row) => sentRow.parse(row)).map(({ id, sent_at }) => [id, sent_at]));
  return [...Map.groupBy(known, ({ fault }) => fault.messageId)].flatMap(([message, group]) => {
    if (message === null || !isSome(group)) return [];
    const reminders = group.flatMap(({ fault }) => fault.remindedAt ?? []);
    const remindedAt = reminders.length > 0 ? Math.max(...reminders) : null;
    return isReminderDue({ toldAt: sentAt.get(message) ?? null, remindedAt }, news.now) ? [[message, group]] : [];
  });
}

/**
 * For when nobody is set who is told. No fault counts as told, so whoever is set later hears of those that are still
 * open, and of the end of those that somebody was told about. Returns what would have been told now.
 */
export async function keepUntold(db: Unit, news: News): Promise<Missed> {
  const over = idsOf(endsToTell(news).map(({ fault }) => fault));
  if (over.length > 0) await db.updateTable('health_fault').set({ end_told: 0 }).where('id', 'in', over).execute();
  const due = (await remindersToTell(db, news)).flatMap(([, group]) => group.map(({ fault }) => fault));
  return { began: idsOf(beginsToTell(news).flat()), open: idsOf(due), over };
}

/** Stores what the operator is to hear, in the transaction in which it happens. It is sent afterwards. */
export async function storeMessages(db: Unit, news: News): Promise<void> {
  const { left, ended, facts, now, zone } = news;
  const watchers = new Map(facts.watchers.map(({ id, name }) => [id, name]));
  const idle = new Set(
    left.flatMap(({ fault: { subject, detail } }) =>
      detail.trouble === 'silent' || detail.trouble === 'idle' ? [subject] : [],
    ),
  );
  const isBlind = facts.watchers.every(({ id }) => idle.has(`watcher:${id}`));

  const ends = [...facts.untold, ...endsToTell(news)];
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
      .where('id', 'in', idsOf(group.map(({ fault }) => fault)))
      .execute();
  }

  for (const group of beginsToTell(news)) {
    const [one, ...more] = group;
    const ids = idsOf(group);
    const nodes = [...new Set(group.flatMap(({ affected }) => [...affected.keys()]))];
    const customers = await customersOf(db, nodes, now);
    const faults = [told(one, facts), ...more.map((fault) => told(fault, facts))] as const;
    const body = words.began(faults, { zone, watchers, isBlind, customers });
    // it goes on with what the operator knows already about the faults that it explains
    const explained = ended.filter(({ takenInBy }) => takenInBy !== undefined && ids.includes(takenInBy));
    const [first = null] = explained.flatMap(({ fault }) => fault.messageId ?? []);
    const id = await store(db, { kind: 'begin', body, reply_to: first }, now);
    await db.updateTable('health_fault').set({ message_id: id }).where('id', 'in', ids).execute();
  }

  for (const [message, group] of await remindersToTell(db, news)) {
    const [one, ...more] = group.map(({ fault }) => told(fault, facts));
    const unknown = group
      .filter(({ judgement }) => judgement.state === 'unknown')
      .map(({ fault }) => told(fault, facts));
    if (!one) continue;
    const body = words.reminded([one, ...more], unknown, now, zone);
    await store(db, { kind: 'reminder', body, reply_to: message }, now);
    await db
      .updateTable('health_fault')
      .set({ reminded_at: now })
      .where('id', 'in', idsOf(group.map(({ fault }) => fault)))
      .execute();
  }
}
