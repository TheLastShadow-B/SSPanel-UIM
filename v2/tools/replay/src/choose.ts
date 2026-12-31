import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { readFile, type Origin, type Recording } from '@panel/recorder';

/** Where the recordings are. */
export const folder = resolve(import.meta.dirname, '../../../recordings');

export interface Step {
  /** With its group in front: `mod_mu-read/access/key-empty`. */
  readonly name: string;
  readonly recording: Recording;
  /** False when it was not asked for, and is only sent because a later one starts from what it leaves. */
  readonly counts: boolean;
}

/** Recordings of which each starts from what the one before it left. The first one starts from the dataset. */
export interface Chain {
  readonly data: Pick<Origin, 'seed' | 'size' | 'dataset'>;
  readonly steps: readonly Step[];
}

/** What was asked for is not there. */
export class ChoiceError extends Error {
  override readonly name = 'ChoiceError';
}

/** All recordings, in the order of their files. */
export function readRecordings(from = folder): readonly Chain[] {
  const chains: { data: Chain['data']; steps: Step[] }[] = [];
  for (const file of globSync('*/*.txt', { cwd: from }).sort()) {
    const { origin, recordings } = readFile(readFileSync(resolve(from, file), 'utf8'));
    let last: Recording | undefined;
    for (const recording of recordings) {
      const step: Step = { name: `${origin.group}/${recording.name}`, recording, counts: true };
      if (recording.after === undefined) {
        chains.push({ data: { seed: origin.seed, size: origin.size, dataset: origin.dataset }, steps: [step] });
      } else if (recording.after === last?.name) {
        chains.at(-1)?.steps.push(step);
      } else {
        throw new Error(`${step.name} does not come after ${recording.after}, from which it starts`);
      }
      last = recording;
    }
  }
  return chains;
}

export const groupOf = (name: string): string => name.split('/')[0] ?? '';
/** The group and the file. */
export const fileOf = (name: string): string => name.split('/').slice(0, 2).join('/');

const namesOf = (chains: readonly Chain[]): string[] => chains.flatMap(({ steps }) => steps.map(({ name }) => name));

/**
 * The names that a text stands for: a group, a file or a recording with exactly this name, and otherwise everything
 * that begins with it. `all` is everything.
 */
function meant(text: string, names: readonly string[]): readonly string[] {
  if (text === 'all') return names;
  const whole = names.filter((name) => name === text || name.startsWith(`${text}/`));
  const found = whole.length > 0 ? whole : names.filter((name) => name.startsWith(text));
  if (text !== '' && found.length > 0) return found;
  const groups = [...new Set(names.map(groupOf))].join(', ');
  throw new ChoiceError(`no recording has the name "${text}", or one that begins with it; the groups are ${groups}`);
}

/** The recordings that one of these texts stands for, each with those that have to be sent before it. */
export function choose(all: readonly Chain[], texts: readonly string[]): readonly Chain[] {
  const names = namesOf(all);
  const wanted = new Set(texts.flatMap((text) => meant(text, names)));
  return all.flatMap(({ data, steps }) => {
    const last = steps.findLastIndex(({ name }) => wanted.has(name));
    if (last === -1) return [];
    return [{ data, steps: steps.slice(0, last + 1).map((step) => ({ ...step, counts: wanted.has(step.name) })) }];
  });
}
