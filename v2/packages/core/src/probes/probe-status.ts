import { roundTo } from '../round/round.ts';

/** The carriers in China whose addresses the nodes measure, in the order in which they are stored. */
export const carriers = ['telecom', 'unicom', 'mobile'] as const;
export type Carrier = (typeof carriers)[number];

/** One attempt to connect: how long it took, or why it failed. */
export type ProbeSample =
  | { readonly latencyMs: number; readonly error: null }
  | { readonly latencyMs: null; readonly error: 'timeout' | 'refused' | 'unreachable' | 'other' };

export interface ProbeResult {
  readonly carrier: string;
  readonly samples: readonly ProbeSample[];
}

/** Every attempt worked, some failed or were slow, none worked, or there was nothing to measure. */
export type ProbeColour = 'green' | 'yellow' | 'red' | 'gray';

/** What one round says about a carrier, whatever the rounds before it said. */
export interface ProbeReading {
  readonly raw: ProbeColour;
  readonly success: number;
  readonly attempts: number;
  /** The median of the attempts that worked. */
  readonly latencyMs: number | undefined;
  readonly targets: number;
}

/** What is known about a carrier after a round. */
export interface ProbeState {
  readonly raw: ProbeColour;
  /** What people are shown. */
  readonly status: ProbeColour;
  /** How many rounds in a row were the same; it stops at 3. */
  readonly streak: number;
}

/** The middle of the values, with two digits. */
export function median(values: readonly number[]): number | undefined {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const [below, above] = [sorted[middle - 1], sorted[middle]];
  if (above === undefined) return undefined;
  return roundTo(sorted.length % 2 === 1 || below === undefined ? above : (below + above) / 2, 2);
}

/** What a round says about one carrier. A target whose median is above the threshold counts as slow. */
export function readingOf(results: readonly ProbeResult[], carrier: Carrier, thresholdMs: number): ProbeReading {
  const own = results.filter((result) => result.carrier === carrier);
  const samples = own.flatMap((result) => result.samples);
  const latenciesOf = (list: readonly ProbeSample[]) =>
    list.flatMap(({ latencyMs }) => (latencyMs === null ? [] : [latencyMs]));
  const latencies = latenciesOf(samples);
  const isSlow = own.some((result) => (median(latenciesOf(result.samples)) ?? 0) > thresholdMs);

  const [attempts, success] = [samples.length, latencies.length];
  const worked = success < attempts || isSlow ? 'yellow' : 'green';
  const raw = attempts === 0 ? 'gray' : success === 0 ? 'red' : worked;
  return { raw, success, attempts, latencyMs: median(latencies), targets: own.length };
}

const longestStreak = 3;

/**
 * One bad round does not change what people see: red has to come three times in a row, the others twice. `before` is
 * what the round just before this one ended with; it is missing after a gap or a change of the settings.
 */
export function settle(raw: ProbeColour, before: ProbeState | undefined): ProbeState {
  const prior = before ?? { raw: 'gray', status: 'gray', streak: 0 };
  const streak = raw === prior.raw ? Math.min(longestStreak, prior.streak + 1) : 1;
  if (raw === 'gray') return { raw, status: 'gray', streak };
  return { raw, status: streak >= (raw === 'red' ? 3 : 2) ? raw : prior.status, streak };
}
