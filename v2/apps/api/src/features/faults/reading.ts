import type { fault, faultList, faultQuestions } from '@panel/contract';
import { healthTimes, isDeaf, mutedUntil, type Mute, type Subject } from '@panel/core';
import type { Unit } from '@panel/db';
import { readDetail, readRecipient, readSubject, type Log } from '@panel/program';
import { z } from 'zod';
import { timeIn } from '../nodes/time.ts';

const whole = z.int().min(0);
const number = z
  .string()
  .regex(/^[0-9]+$/)
  .transform(Number)
  .pipe(z.int());
const faultRow = z.object({
  id: number,
  place: z.enum(['node', 'entry', 'china', 'watcher', 'page', 'panel']),
  subject: z.string(),
  subject_name: z.string(),
  unstable: whole,
  detail: z.string(),
  began_at: whole,
  opened_at: whole,
  ended_at: whole.nullable(),
  end_reason: z.enum(['over', 'hidden', 'deleted', 'not_tested', 'not_watched', 'taken_in']).nullable(),
  taken_in_by: number.nullable(),
  message_id: number.nullable(),
  waiting_id: number.nullable(),
});
const affectedRow = z.object({ fault_id: number, node_id: number, node_name: z.string() });
const watcherRow = z.object({ id: whole, name: z.string() });
const muteRow = z.object({ subject: z.string(), begins_at: whole, ends_at: whole });
const roundRow = z.object({ round_at: whole, deaf_since: whole });

const usualLimit = 50;

/** What is read about the faults themselves. */
interface Around {
  readonly now: number;
  readonly zone: string;
  readonly affected: ReadonlyMap<number, readonly { readonly id: number; readonly name: string }[]>;
  readonly watchers: ReadonlyMap<number, string>;
  readonly mutes: readonly Mute[];
}

function describe(row: z.output<typeof faultRow>, around: Around): z.input<typeof fault> | undefined {
  const subject = readSubject(row.subject);
  if (subject === undefined) return undefined;
  const { zone, now } = around;
  const { kind, id } = aboutWhat(subject);
  const { reached, entries = [], watchers = [], works, trouble } = readDetail(row.detail);
  const affected = around.affected.get(row.id) ?? [];
  const until =
    row.ended_at === null
      ? mutedUntil({ subject, affected: affected.map(({ id }) => id) }, around.mutes, now)
      : undefined;
  return {
    id: row.id,
    place: row.place,
    subject: { kind, id, name: row.subject_name },
    unstable: row.unstable !== 0,
    began: timeIn(zone, row.began_at),
    certain: timeIn(zone, row.opened_at),
    ended: row.ended_at === null ? null : timeIn(zone, row.ended_at),
    end_reason: row.end_reason,
    taken_in_by: row.taken_in_by,
    affected: [...affected],
    evidence: {
      reached: reached ?? null,
      entries: [...entries],
      watchers: watchers.map((id) => ({ id, name: around.watchers.get(id) ?? null })),
      works_elsewhere: works ?? null,
      trouble: trouble ?? null,
    },
    told: row.message_id === null ? 'no' : row.waiting_id === null ? 'sent' : 'waiting',
    muted_until: until === undefined ? null : timeIn(zone, until),
  };
}

function aboutWhat(subject: Subject): Pick<z.input<typeof fault>['subject'], 'kind' | 'id'> {
  if (subject === 'panel') return { kind: 'panel', id: null };
  if (subject === 'watchers:all') return { kind: 'all_watchers', id: null };
  if (subject === 'watchers:china') return { kind: 'watchers_in_china', id: null };
  const [kind, id] = subject.split(/:(.*)/s);
  const known = z.enum(['node', 'entry', 'watcher', 'page']).parse(kind);
  return { kind: known, id: known === 'entry' ? null : Number(id) };
}

/** The faults that were asked for. What was ended goes back in time, page by page, from the one that ended last. */
export async function readFaults(
  db: Unit,
  { state, cursor, limit = usualLimit }: z.output<typeof faultQuestions>,
  { now: at, zone, log }: { readonly now: Date; readonly zone: string; readonly log: Log },
): Promise<z.input<typeof faultList>> {
  const now = Math.floor(at.getTime() / 1000);
  const isOpen = state === 'open';
  const ofState = db.selectFrom('health_fault').where('ended_at', isOpen ? 'is' : 'is not', null);
  let query = ofState
    .leftJoin('health_message as waiting', (join) =>
      join.onRef('waiting.id', '=', 'health_fault.message_id').on('waiting.sent_at', 'is', null),
    )
    .select(['health_fault.id', 'place', 'subject', 'subject_name', 'unstable', 'detail', 'began_at', 'opened_at'])
    .select(['ended_at', 'end_reason', 'taken_in_by', 'message_id', 'waiting.id as waiting_id']);
  if (isOpen) {
    query = query.orderBy('began_at', 'desc').orderBy('health_fault.id', 'desc');
  } else {
    query = query
      .orderBy('ended_at', 'desc')
      .orderBy('health_fault.id', 'desc')
      .limit(limit + 1);
    if (cursor !== undefined) {
      const [endedAt = 0, id = 0] = cursor.split('-').map(Number);
      query = query.where((row) =>
        row.or([
          row('ended_at', '<', endedAt),
          row.and([row('ended_at', '=', endedAt), row('health_fault.id', '<', String(id))]),
        ]),
      );
    }
  }
  const [rows, { total }, round, watchers, mutes, told] = await Promise.all([
    query.execute(),
    ofState.select((row) => row.fn.countAll().as('total')).executeTakeFirstOrThrow(),
    db.selectFrom('health_round').select(['round_at', 'deaf_since']).where('id', '=', 1).executeTakeFirst(),
    db.selectFrom('health_watcher').select(['id', 'name']).execute(),
    isOpen
      ? db.selectFrom('health_mute').select(['subject', 'begins_at', 'ends_at']).where('ends_at', '>', now).execute()
      : [],
    readRecipient(db),
  ]);
  const found = rows.map((row) => faultRow.parse(row));
  const page = isOpen ? found : found.slice(0, limit);
  const nodes =
    page.length === 0
      ? []
      : await db
          .selectFrom('health_fault_node')
          .select(['fault_id', 'node_id', 'node_name'])
          .where(
            'fault_id',
            'in',
            page.map(({ id }) => String(id)),
          )
          .orderBy('node_id')
          .execute();
  const affected = Map.groupBy(
    nodes.map((row) => affectedRow.parse(row)),
    ({ fault_id }) => fault_id,
  );
  const around: Around = {
    ...{ now, zone },
    affected: new Map(
      [...affected].map(([id, own]) => [id, own.map(({ node_id, node_name }) => ({ id: node_id, name: node_name }))]),
    ),
    watchers: new Map(watchers.map((row) => watcherRow.parse(row)).map(({ id, name }) => [id, name])),
    mutes: mutes
      .map((row) => muteRow.parse(row))
      .map((row) => ({ subject: row.subject, from: row.begins_at, until: row.ends_at })),
  };
  const last = page.at(-1);
  const { round_at: lookedAt, deaf_since: deafSince } = roundRow.parse(round ?? { round_at: 0, deaf_since: 0 });
  return {
    data: page.flatMap((row) => {
      const described = describe(row, around);
      if (!described) log.error({ fault: row.id }, 'nobody knows what this fault is about, so it is left out');
      return described ?? [];
    }),
    meta: {
      total: z.coerce.number().int().parse(total),
      next_cursor: found.length > page.length && last ? `${last.ended_at ?? 0}-${last.id}` : null,
      last_look: lookedAt === 0 ? null : timeIn(zone, lookedAt),
      is_looking: lookedAt !== 0 && Math.abs(now - lookedAt) < healthTimes.gap,
      notices_silence: !isDeaf({ deafSince }, now),
      is_anybody_told: told.recipient !== undefined,
      settings_to_mend: [...(told.toMend ?? [])],
    },
  };
}
