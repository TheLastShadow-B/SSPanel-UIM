import type { nodeConnectivity } from '@panel/contract';
import {
  carriers,
  historyOf,
  historyStart,
  isFresh,
  lineState,
  readingOf,
  troublesOf,
  type Carrier,
  type History,
  type ProbeColour,
  type ProbeSample,
  type Reading,
  type TimedReading,
} from '@panel/core';
import type { Unit } from '@panel/db';
import { z } from 'zod';
import { ProblemError } from '../../errors/problem.ts';
import { inPieces } from '../../load/pieces.ts';
import type { Log } from '../../log/log.ts';
import { secondsBetweenRounds } from '../node-api/probe-settings.ts';
import { lineOf, perCarrier, readOr, readStates, type StoredStates } from './lines.ts';
import { timeIn } from './time.ts';

type Answer = z.input<typeof nodeConnectivity>['data'];

const setUp = z.object({
  enabled: z.int().nullable(),
  threshold_ms: z.int().nullable(),
  group_id: z.int().nullable(),
});
/** What counts for a node that nobody has set up to measure. */
const usual = { threshold_ms: 250, group_id: 1 };

const storedTarget = z.object({
  id: z.int(),
  carrier: z.string(),
  label: z.string(),
  ip: z.string(),
  port: z.int(),
});
type Target = z.infer<typeof storedTarget>;

const storedResults = z.array(
  z.object({
    target_id: z.int(),
    carrier: z.string(),
    samples: z.array(
      z.union([
        z.object({ latency_ms: z.number(), error: z.null() }),
        z.object({ latency_ms: z.null(), error: z.enum(['timeout', 'refused', 'unreachable', 'other']) }),
      ]),
    ),
  }),
);

/** What one round found out: about the carriers as it was confirmed, and about each target by itself. */
interface Round {
  readonly measuredAt: number;
  readonly states: StoredStates;
  readonly targets: ReadonlyMap<number, TargetReading>;
}
interface TargetReading extends Reading {
  readonly latencyMs: number | undefined;
}

/** A target counts by what this round read, so that it can be seen which one of them drags its carrier down. */
function readTargets(json: string, { targets, thresholdMs }: Wanted, states: Round['states']): Round['targets'] {
  const results = new Map(storedResults.parse(JSON.parse(json)).map((result) => [result.target_id, result]));
  return new Map(
    targets.flatMap(({ id, carrier }) => {
      const result = results.get(id);
      const own = carriers.find((name) => name === carrier);
      if (!result || !own) return [];
      const samples = result.samples.map(({ latency_ms, error }): ProbeSample =>
        latency_ms === null ? { latencyMs: null, error } : { latencyMs: latency_ms, error: null },
      );
      const { raw, success, attempts, latencyMs } = readingOf([{ carrier: result.carrier, samples }], own, thresholdMs);
      const seconds = states[own]?.interval_seconds ?? 60;
      return [[id, { status: raw, success, attempts, latencyMs, seconds }] as const];
    }),
  );
}

interface Wanted {
  readonly targets: readonly Target[];
  readonly thresholdMs: number;
}

/** Reading one takes some tenths of a millisecond: a day has 1440 of them, with every attempt at every target. */
const roundsInOneGo = 50;

async function roundsOf(db: Unit, log: Log, node: number, now: number, wanted: Wanted): Promise<readonly Round[]> {
  const rows = await db
    .selectFrom('tcp_probe_round')
    .select(['measured_at', 'results', 'states'])
    .where('node_id', '=', node)
    // the same as the two times, and there is an index for it
    .where('minute', '>=', Math.floor(historyStart(now) / 60))
    .where('minute', '<=', Math.floor(now / 60))
    .where('measured_at', '<=', now)
    .orderBy('minute')
    .execute();
  const rounds: Round[] = [];
  await inPieces(
    rows,
    ({ measured_at, results, states }) => {
      const read = readOr(log, node, () => {
        const own = readStates(states);
        return { states: own, targets: readTargets(results, wanted, own) };
      });
      // one that is broken is still the last that was heard, as in the list of all nodes
      rounds.push({ measuredAt: measured_at, ...(read ?? { states: {}, targets: new Map() }) });
    },
    roundsInOneGo,
  );
  return rounds;
}

const described = ({ cells, availabilityPercent, coveragePercent }: History) => ({
  availability_percent: availabilityPercent ?? null,
  coverage_percent: coveragePercent,
  cells: cells.map(({ state, success, attempts, coveragePercent }) => ({
    state,
    successes: success,
    attempts,
    coverage_percent: coveragePercent,
  })),
});

const colours = { ok: 'green', slow: 'yellow', down: 'red', unknown: 'gray', not_tested: 'gray' } as const;

/** The last 24 hours of a node: how it reached each carrier, and each target of its group. */
export async function connectivityOf(
  db: Unit,
  { node, at, zone, log }: { readonly node: number; readonly at: Date; readonly zone: string; readonly log: Log },
): Promise<Answer> {
  const now = Math.floor(at.getTime() / 1000);
  const found = await db
    .selectFrom('node')
    .leftJoin('tcp_probe', 'tcp_probe.node_id', 'node.id')
    .select(['tcp_probe.enabled', 'tcp_probe.threshold_ms', 'tcp_probe.group_id'])
    .where('node.id', '=', String(node))
    .executeTakeFirst();
  if (!found) throw new ProblemError('not_found');
  const own = setUp.parse(found);
  const enabled = (own.enabled ?? 0) !== 0;
  const thresholdMs = own.threshold_ms ?? usual.threshold_ms;
  const targets = (
    await db
      .selectFrom('tcp_probe_target')
      .select(['id', 'carrier', 'label', 'ip', 'port'])
      .where('group_id', '=', own.group_id ?? usual.group_id)
      .orderBy('id')
      .execute()
  ).map((row) => storedTarget.parse(row));
  const interval = secondsBetweenRounds(targets.length);
  const rounds = await roundsOf(db, log, node, now, { targets, thresholdMs });

  const latest = rounds.at(-1);
  const newest = enabled && latest && isFresh(latest.measuredAt, now, interval) ? latest : undefined;
  const history = (reading: (round: Round) => Reading | undefined, colour: ProbeColour): History =>
    historyOf(
      rounds.map((round) => ({ measuredAt: round.measuredAt, reading: reading(round) })),
      now,
      colour,
    );
  const ofCarrier =
    (carrier: Carrier) =>
    (round: Round): Reading | undefined => {
      const state = round.states[carrier];
      return state && { ...state, seconds: state.interval_seconds };
    };

  const describeTarget = ({ id, label, ip, port }: Target) => {
    const reading = newest?.targets.get(id);
    const state = lineState(reading?.status ?? 'gray');
    return {
      id,
      label,
      address: ip,
      port,
      state,
      latency_ms: reading?.latencyMs ?? null,
      successes: reading?.success ?? 0,
      attempts: reading?.attempts ?? 0,
      ...described(history((round) => round.targets.get(id), colours[state])),
    };
  };
  return {
    enabled,
    threshold_ms: thresholdMs,
    interval_seconds: interval,
    last_measured: latest ? timeIn(zone, latest.measuredAt) : null,
    from: timeIn(zone, historyStart(now)),
    to: timeIn(zone, now),
    cell_minutes: 15,
    carriers: perCarrier((carrier) => {
      const own = targets.filter((target) => target.carrier === carrier);
      const line = lineOf(enabled && own.length > 0, newest?.states[carrier]);
      return {
        ...line,
        ...described(history(ofCarrier(carrier), colours[line.state])),
        targets: own.map(describeTarget),
      };
    }),
    troubles: carriers
      .flatMap((carrier) =>
        troublesOf(
          rounds.map((round): TimedReading => ({ measuredAt: round.measuredAt, reading: ofCarrier(carrier)(round) })),
          now,
          newest !== undefined,
        ).map((trouble) => ({ carrier, ...trouble })),
      )
      .toSorted((a, b) => b.from - a.from)
      .map(({ carrier, state, from, to }) => ({
        carrier,
        state,
        from: timeIn(zone, from),
        to: to === undefined ? null : timeIn(zone, to),
      })),
  };
}
