import { carriers, type Carrier } from '@panel/core';
import { z } from 'zod';
import type { Log } from '../log/log.ts';

// What is stored of a round, read in one way for all answers. Whatever cannot be read costs only what it is about: one
// broken row must not take the list of all nodes away, and one broken carrier not the other two.

const colour = z.enum(['green', 'yellow', 'red', 'gray']);
const whole = z.int().min(0);
const milliseconds = z.number().min(0);

const reading = z
  .object({
    raw: colour,
    /** What the rounds before it confirmed. */
    status: colour,
    success: whole,
    attempts: whole,
    latency_ms: milliseconds.nullable(),
    // rounds from before it depended on the number of targets do not say it
    interval_seconds: whole.default(60),
  })
  .refine(({ success, attempts }) => success <= attempts);
/** What a round says about one carrier. */
export type StoredReading = z.infer<typeof reading>;
export type StoredStates = Readonly<Partial<Record<Carrier, StoredReading>>>;

const result = z.object({
  target_id: z.int(),
  carrier: z.string(),
  samples: z.array(
    z.union([
      z.object({ latency_ms: milliseconds, error: z.null() }),
      z.object({ latency_ms: z.null(), error: z.enum(['timeout', 'refused', 'unreachable', 'other']) }),
    ]),
  ),
});
/** What a round says about one target: every attempt to connect. */
export type StoredResult = z.infer<typeof result>;

/** What could be read of something that is stored, and whether that was all of it. */
export interface Read<T> {
  readonly value: T;
  readonly isWhole: boolean;
}

/** Undefined when it is no JSON. Why not is told to nobody, because the parser repeats the text. */
function jsonIn(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** What a round says about the carriers. One that it did not measure is not in it. Undefined when it says nothing at all. */
export function readStates(text: string): Read<StoredStates | undefined> {
  const stored = jsonIn(text);
  if (!isObject(stored)) return { value: undefined, isWhole: false };
  const value: Partial<Record<Carrier, StoredReading>> = {};
  let isWhole = true;
  for (const carrier of carriers) {
    if (!Object.hasOwn(stored, carrier)) continue;
    const { data } = reading.safeParse(stored[carrier]);
    if (data) value[carrier] = data;
    else isWhole = false;
  }
  return { value, isWhole };
}

/** What a round says about each target, by its number. */
export function readResults(text: string): Read<ReadonlyMap<number, StoredResult>> {
  const stored = jsonIn(text);
  if (!Array.isArray(stored)) return { value: new Map(), isWhole: false };
  const read = stored.flatMap((one: unknown) => result.safeParse(one).data ?? []);
  return { value: new Map(read.map((one) => [one.target_id, one])), isWhole: read.length === stored.length };
}

export function warnOfBroken(log: Pick<Log, 'warn'>, node: number, rounds: number): void {
  if (rounds > 0) log.warn({ node, rounds }, 'rounds of the probes cannot be read, or not all that they say');
}
