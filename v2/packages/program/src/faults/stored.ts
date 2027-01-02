import { steps, watcherTroubles, type FaultDetail, type Subject } from '@panel/core';
import { z } from 'zod';

const id = z
  .string()
  .regex(/^[1-9][0-9]*$/)
  .transform(Number)
  .pipe(z.int());

/** Reads what a fault is about from its text. Undefined: it is not one that the panel wrote. */
export function readSubject(text: string): Subject | undefined {
  if (text === 'panel' || text === 'watchers:all' || text === 'watchers:china') return text;
  const [kind, rest = ''] = text.split(/:(.*)/s);
  if (kind === 'entry') return rest === '' ? undefined : `entry:${rest}`;
  if (kind !== 'node' && kind !== 'watcher' && kind !== 'page') return undefined;
  const number = id.safeParse(rest);
  return number.success ? `${kind}:${number.data}` : undefined;
}

const detail = z.object({
  entries: z.array(z.string()).exactOptional(),
  watchers: z.array(z.int()).exactOptional(),
  reached: z.enum(steps).exactOptional(),
  works: z.boolean().exactOptional(),
  trouble: z.enum(watcherTroubles).exactOptional(),
  alone: z.boolean().exactOptional(),
  aloneInChina: z.boolean().exactOptional(),
});

/** Reads the details of a fault. What is broken counts as nothing known, because the fault itself is there all the same. */
export function readDetail(text: string): FaultDetail {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return {};
  }
  const read = detail.safeParse(value);
  return read.success ? read.data : {};
}
