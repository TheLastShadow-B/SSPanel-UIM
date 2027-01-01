import { colourNow, isFresh, lineState, type Carrier, type CarrierState } from '@panel/core';
import { sql, type Unit } from '@panel/db';
import { z } from 'zod';
import type { Log } from '../../log/log.ts';
import { secondsBetweenRounds } from '../node-api/probe-settings.ts';

const colour = z.enum(['green', 'yellow', 'red', 'gray']);
const whole = z.int().min(0);

const reading = z.object({
  raw: colour,
  /** What the rounds before it confirmed. */
  status: colour,
  success: whole,
  attempts: whole,
  latency_ms: z.number().nullable(),
  // rounds from before it depended on the number of targets do not say it
  interval_seconds: whole.default(60),
});
/** What a round says about one carrier. */
export type StoredReading = z.infer<typeof reading>;

const readings = z.object({ telecom: reading.optional(), unicom: reading.optional(), mobile: reading.optional() });
export type StoredStates = z.infer<typeof readings>;
export const readStates = (json: string): StoredStates => readings.parse(JSON.parse(json));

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

/** A round that cannot be read is as good as none. One broken row must not take the list of all nodes away. */
export function readOr<T>(log: Log, node: number, read: () => T): T | undefined {
  try {
    return read();
  } catch {
    log.warn({ node }, 'a round of the probes cannot be read and is left out');
    return undefined;
  }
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
): Promise<(node: number) => Record<Carrier, Line>> {
  const targetsOfGroups = db
    .selectFrom('tcp_probe_target')
    .select(['group_id', 'carrier', (row) => row.fn.countAll().as('targets')])
    .groupBy(['group_id', 'carrier']);

  // the last entry of each node in the index. MAX(minute) is the same, but the database would read every round for it
  const newest = sql<number>`(
    SELECT minute FROM tcp_probe_round WHERE node_id = tcp_probe.node_id ORDER BY minute DESC LIMIT 1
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
  const lines = new Map<number, Record<Carrier, Line>>();
  for (const row of measured) {
    const { node_id, group_id, measured_at, states } = measuring.parse(row);
    const own = targets.filter((one) => one.group_id === group_id);
    const seconds = secondsBetweenRounds(own.reduce((sum, one) => sum + one.targets, 0));
    const counts = measured_at !== null && states !== null && isFresh(measured_at, now, seconds);
    const round = counts ? readOr(log, node_id, () => readStates(states)) : undefined;
    lines.set(
      node_id,
      perCarrier((carrier) =>
        lineOf(
          own.some((one) => one.carrier === carrier),
          round?.[carrier],
        ),
      ),
    );
  }
  return (id) => lines.get(id) ?? perCarrier(() => notTested);
}
