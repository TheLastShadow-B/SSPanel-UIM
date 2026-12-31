import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { v2 } from '../lib/paths.ts';

const folder = resolve(v2, 'recordings');

/** How many recordings there are: each begins with a line of its own. */
export function recordingCount(): number {
  return globSync('*/*.txt', { cwd: folder })
    .map((file) => readFileSync(resolve(folder, file), 'utf8').match(/^=== /gm)?.length ?? 0)
    .reduce((sum, count) => sum + count, 0);
}

/** The recorder counts them; the check `recordings` makes sure that every other line has a reason. */
export function coveredLines(): string {
  const [, covered, all] =
    /^covered (\d+) of (\d+) lines$/m.exec(readFileSync(resolve(folder, 'coverage.txt'), 'utf8')) ?? [];
  if (covered === undefined || all === undefined) throw new Error('coverage.txt does not say how many lines ran');
  return `${covered}/${all} lines; not-covered.txt has the others`;
}
