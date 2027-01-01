import { colourNow, isFresh, lastMoment, lineState, type Carrier, type CarrierState } from '@panel/core';
import { sql, type Unit } from '@panel/db';
import { z } from 'zod';
import type { Log } from '../../log/log.ts';
import { secondsBetweenRounds } from '../node-api/probe-settings.ts';
import { readStates, warnOfBroken, type StoredReading } from './rounds.ts';

/** Something for each of the three carriers. */
export const perCarrier = <T>(make: (carrier: Carrier) => T): Record<Carrier, T> => ({
  telecom: make('telecom'),
  unicom: make('unicom'),
  mobile: make('mobile'),
});

/** How a carrier is reached now. */
export interface Line {
  readonly state: CarrierState;
  readonly latency_ms: number | null;
}
const notTested: Line = { state: 'not_tested', latency_ms: null };

/** By the newest round, or by nothing when there is none that still counts. */
export function lineOf(isTested: boolean, newest: StoredReading | undefined): Line {
  if (!isTested) return notTested;
  const state = lineState(newest ? colourNow(newest) : 'gray');
  return { state, latency_ms: state === 'unknown' ? null : (newest?.latency_ms ?? null) };
}

/** What the probes say about a node now. */
export interface Lines {
  readonly carriers: Readonly<Record<Carrier, Line>>;
  /** It is set up to measure something, and there is no round that still counts. */
  readonly isUnmeasured: boolean;
}

const target = z.object({ group_id: z.int(), carrier: z.string(), targets: z.coerce.number().int() });
const measuring = z.object({
  node_id: z.int(),
  group_id: z.int(),
  measured_at: z.int().nullable(),
  states: z.string().nullable(),
});

/**
 * How every node reaches the three carriers, or only `node`. What a deleted node has left behind is in it as well, and
 * nobody asks for it.
 */
export async function linesOfNodes(
  db: Unit,
  { now, log, node }: { readonly now: number; readonly log: Log; readonly node?: number },
): Promise<(node: number) => Lines> {
  const targetsOfGroups = db
    .selectFrom('tcp_probe_target')
    .select(['group_id', 'carrier', (row) => row.fn.countAll().as('targets')])
    .groupBy(['group_id', 'carrier']);

  // The last entry of each node in the index. MAX(minute) is the same, but the database would read every round for it,
  // and so it would for a question that wants the second as well. Only in the last minute can one be too late to count.
  const last = lastMoment(now);
  const lastMinute = Math.floor(last / 60);
  const newest = sql<number>`COALESCE(
    (SELECT minute FROM tcp_probe_round
      WHERE node_id = tcp_probe.node_id AND minute = ${lastMinute} AND measured_at <= ${last}),
    (SELECT minute FROM tcp_probe_round
      WHERE node_id = tcp_probe.node_id AND minute < ${lastMinute} ORDER BY minute DESC LIMIT 1)
  )`;
  let query = db
    .selectFrom('tcp_probe')
    .leftJoin('tcp_probe_round as round', (join) =>
      join.onRef('round.node_id', '=', 'tcp_probe.node_id').on('round.minute', '=', newest),
    )
    .select(['tcp_probe.node_id', 'tcp_probe.group_id', 'round.measured_at', 'round.states'])
    .where('tcp_probe.enabled', '<>', 0);
  if (node !== undefined) query = query.where('tcp_probe.node_id', '=', node);

  const [found, measured] = await Promise.all([targetsOfGroups.execute(), query.execute()]);
  const targets = found.map((row) => target.parse(row));
  const lines = new Map<number, Lines>();
  for (const row of measured) {
    const { node_id, group_id, measured_at, states } = measuring.parse(row);
    const own = targets.filter((one) => one.group_id === group_id);
    const seconds = secondsBetweenRounds(own.reduce((sum, one) => sum + one.targets, 0));
    const counts = measured_at !== null && states !== null && isFresh(measured_at, now, seconds);
    const round = counts ? readStates(states) : undefined;
    warnOfBroken(log, node_id, round?.isWhole === false ? 1 : 0);
    lines.set(node_id, {
      carriers: perCarrier((carrier) =>
        lineOf(
          own.some((one) => one.carrier === carrier),
          round?.value?.[carrier],
        ),
      ),
      isUnmeasured: own.length > 0 && round?.value === undefined,
    });
  }
  const nothing: Lines = { carriers: perCarrier(() => notTested), isUnmeasured: false };
  return (id) => lines.get(id) ?? nothing;
}
