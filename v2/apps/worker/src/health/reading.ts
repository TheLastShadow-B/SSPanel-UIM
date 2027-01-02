import {
  faultPlaces,
  healthTimes,
  isOfSome,
  steps,
  type CarrierState,
  type Course,
  type FaultDetail,
  type FaultPlace,
  type Mute,
  type Seen,
  type Subject,
  type Tested,
} from '@panel/core';
import type { Unit } from '@panel/db';
import { linesOfNodes, readDetail, readSubject, type Log } from '@panel/program';
import { z } from 'zod';

const whole = z.int().min(0);
/** The ids of nodes are 64 bits wide and arrive as text. */
const nodeId = z.string().transform(Number).pipe(z.int());
/** An id that is only ever handed back to the database. */
export const rowId = z.string().regex(/^[0-9]+$/);
const yesOrNo = whole.transform((value) => value !== 0);

const watcherRow = z.object({
  id: whole,
  name: z.string(),
  in_china: yesOrNo,
  heard_at: whole,
  off_from: whole.nullable(),
  off_until: whole.nullable(),
  awake_since: whole,
});
const heldRow = z.object({ node_id: nodeId, seconds: whole, began_at: whole, held_at: whole });
const nodeRow = z.object({ id: nodeId, name: z.string(), type: whole, node_heartbeat: whole });
const resultRow = z.object({
  watcher_id: whole,
  node_id: nodeId,
  entry: z.string().min(1),
  round: whole,
  tested_at: whole,
  reached: z.enum(steps),
  page_1: yesOrNo.nullable(),
  page_2: yesOrNo.nullable(),
  failures: whole,
  since: whole,
});
const faultRow = z.object({
  id: rowId,
  place: z.enum(faultPlaces),
  subject: z.string(),
  subject_name: z.string(),
  unstable: yesOrNo,
  detail: z.string(),
  began_at: whole,
  opened_at: whole,
  good_news: z.string().transform(Number).pipe(whole).nullable(),
  good_at: whole.nullable(),
  message_id: rowId.nullable(),
  reminded_at: whole.nullable(),
  ended_at: whole.nullable(),
  end_reason: z.enum(['over', 'hidden', 'deleted', 'not_tested', 'not_watched', 'taken_in']).nullable(),
});
const affectedRow = z.object({ fault_id: rowId, node_id: nodeId, node_name: z.string() });
const muteRow = z.object({ subject: z.string(), begins_at: whole, ends_at: whole });

/** A fault as it is stored. */
export interface OpenFault extends Course {
  readonly id: string;
  readonly place: FaultPlace;
  readonly subject: Subject;
  readonly name: string;
  readonly detail: FaultDetail;
  readonly beganAt: number;
  /** When it was certain. */
  readonly openedAt: number;
  readonly messageId: string | null;
  readonly remindedAt: number | null;
  /** All nodes that it has affected so far, with the names that they had. */
  readonly affected: ReadonlyMap<number, string>;
}

/** Why a fault has ended. */
export type EndReason = 'over' | 'hidden' | 'deleted' | 'not_tested' | 'not_watched' | 'taken_in';

/** A fault that has ended. */
export interface EndedFault {
  readonly fault: OpenFault;
  readonly endedAt: number;
  readonly reason: EndReason;
}

/** Everything that a round looks at. */
export interface Facts {
  /** Those that are switched on. */
  readonly watchers: readonly (Seen['watchers'][number] & { readonly name: string })[];
  /** Those that are switched off for now. */
  readonly off: readonly {
    readonly id: number;
    readonly inChina: boolean;
    readonly heardAt: number;
    readonly since: number;
  }[];
  /** Nodes about which something was undecided just now, and for how long altogether. */
  readonly held: ReadonlyMap<number, { readonly seconds: number; readonly beganAt: number }>;
  readonly nodes: readonly {
    readonly id: number;
    readonly name: string;
    readonly visible: boolean;
    readonly lastCheckIn: number;
  }[];
  readonly tests: readonly Tested[];
  readonly open: readonly OpenFault[];
  /** Those that ended lately, and whose end the operator has still to hear of. */
  readonly untold: readonly EndedFault[];
  readonly mutes: readonly Mute[];
}

/** Results that are older say nothing about now, and only whether anybody still uses an entry, or sees a fault. */
const oldest = healthTimes.forgotten;

/** Reads it all, the newest there is. Call it in the transaction that holds the row of the rounds. */
export async function readFacts(db: Unit, { now, log }: { readonly now: number; readonly log: Log }): Promise<Facts> {
  const watchers = await db
    .selectFrom('health_watcher')
    .select(['id', 'name', 'in_china', 'heard_at', 'off_from', 'off_until', 'awake_since'])
    .execute();
  const held = await db.selectFrom('health_held').select(['node_id', 'seconds', 'began_at', 'held_at']).execute();
  const nodes = await db.selectFrom('node').select(['id', 'name', 'type', 'node_heartbeat']).execute();
  const faults = db
    .selectFrom('health_fault')
    .select(['id', 'place', 'subject', 'subject_name', 'unstable', 'detail', 'began_at', 'opened_at'])
    .select(['good_news', 'good_at', 'message_id', 'reminded_at', 'ended_at', 'end_reason'])
    .orderBy('id');
  const open = await faults.where('open_name', 'is not', null).execute();
  const untold = await faults.where('end_told', '=', 0).execute();
  // who saw one of these may have fallen silent, and what counts is when they tested it last
  const ofSome = open.filter(({ place }) => isOfSome(place)).map(({ subject }) => subject.split(/:(.*)/s));
  const named = (kind: string): string[] => ofSome.flatMap(([one, id = '']) => (one === kind ? [id] : []));
  const [nodesOfSome, entriesOfSome] = [named('node'), named('entry')];
  const results = await db
    .selectFrom('health_result')
    .select([
      'watcher_id',
      'node_id',
      'entry',
      'round',
      'tested_at',
      'reached',
      'page_1',
      'page_2',
      'failures',
      'since',
    ])
    .where((row) =>
      row.or([
        row('tested_at', '>', now - oldest),
        ...(nodesOfSome.length > 0 ? [row('node_id', 'in', nodesOfSome)] : []),
        ...(entriesOfSome.length > 0 ? [row('entry', 'in', entriesOfSome)] : []),
      ]),
    )
    .execute();
  const affected =
    open.length === 0
      ? []
      : await db
          .selectFrom('health_fault_node')
          .innerJoin('health_fault', 'health_fault.id', 'health_fault_node.fault_id')
          .select(['fault_id', 'node_id', 'node_name'])
          .where('open_name', 'is not', null)
          .orderBy('node_id')
          .execute();
  const mutes = await db
    .selectFrom('health_mute')
    .select(['subject', 'begins_at', 'ends_at'])
    .where('ends_at', '>', now)
    .execute();

  const ofFaults = new Map<string, Map<number, string>>();
  for (const row of affected) {
    const { fault_id, node_id, node_name } = affectedRow.parse(row);
    const names = ofFaults.get(fault_id) ?? new Map<number, string>();
    ofFaults.set(fault_id, names.set(node_id, node_name));
  }
  const readFault = (row: unknown): (EndedFault | { readonly fault: OpenFault; readonly endedAt: null })[] => {
    const fault = faultRow.parse(row);
    const subject = readSubject(fault.subject);
    if (subject === undefined) {
      log.error({ fault: fault.id }, 'nobody knows what this fault is about, so it stays as it is');
      return [];
    }
    const stored: OpenFault = {
      ...{ id: fault.id, place: fault.place, subject, name: fault.subject_name },
      ...{ unstable: fault.unstable, detail: readDetail(fault.detail) },
      ...{ beganAt: fault.began_at, openedAt: fault.opened_at, goodNews: fault.good_news, goodAt: fault.good_at },
      ...{ messageId: fault.message_id, remindedAt: fault.reminded_at },
      affected: ofFaults.get(fault.id) ?? new Map<number, string>(),
    };
    return fault.ended_at === null || fault.end_reason === null
      ? [{ fault: stored, endedAt: null }]
      : [{ fault: stored, endedAt: fault.ended_at, reason: fault.end_reason }];
  };
  const ofWatchers = watchers
    .map((row) => watcherRow.parse(row))
    .map(({ id, name, in_china, heard_at, off_from, off_until, awake_since }) => ({
      ...{ id, name, inChina: in_china, heardAt: heard_at, awakeSince: awake_since },
      ...{ since: off_from ?? 0, onSince: off_until ?? 0, isOff: off_until !== null && now < off_until },
    }));
  return {
    watchers: ofWatchers.filter(({ isOff }) => !isOff),
    off: ofWatchers.filter(({ isOff }) => isOff),
    held: new Map(
      held
        .map((row) => heldRow.parse(row))
        .filter(({ held_at }) => Math.abs(now - held_at) <= healthTimes.sameTrouble)
        .map(({ node_id, seconds, began_at }) => [node_id, { seconds, beganAt: began_at }]),
    ),
    nodes: nodes.map((row) => {
      const { id, name, type, node_heartbeat } = nodeRow.parse(row);
      return { id, name, visible: type !== 0, lastCheckIn: node_heartbeat };
    }),
    tests: results.map((row) => {
      const { watcher_id, node_id, entry, round, tested_at, reached, page_1, page_2, failures, since } =
        resultRow.parse(row);
      return {
        ...{ watcher: watcher_id, node: node_id, entry, round, at: tested_at, reached, failures, since },
        pages: [page_1, page_2],
      };
    }),
    open: open.flatMap(readFault).map(({ fault }) => fault),
    untold: untold.flatMap(readFault).flatMap((one) => (one.endedAt === null ? [] : [one])),
    mutes: mutes.map((row) => {
      const { subject, begins_at, ends_at } = muteRow.parse(row);
      return { subject, from: begins_at, until: ends_at };
    }),
  };
}

/** How each node reaches the three carriers, by its own measurements. That they are broken is for the API to say. */
export async function readCarriers(db: Unit, now: number): Promise<(node: number) => readonly CarrierState[]> {
  const lines = await linesOfNodes(db, { now, log: { warn: () => undefined } });
  return (node) => Object.values(lines(node).carriers).map(({ state }) => state);
}

/** What the rules are asked about. */
export const seenBy = (
  facts: Facts,
  {
    now,
    listening,
    carriers,
  }: Pick<Seen, 'now' | 'listening'> & { readonly carriers: (node: number) => readonly CarrierState[] },
): Seen => ({
  now,
  listening,
  watchers: facts.watchers,
  // one that was never heard is still being set up
  off: facts.off.filter(({ heardAt }) => heardAt > 0),
  held: new Map([...facts.held].map(([node, { seconds }]) => [node, seconds])),
  nodes: facts.nodes.map((node) => ({ ...node, carriers: carriers(node.id) })),
  tests: facts.tests,
  open: facts.open,
});
