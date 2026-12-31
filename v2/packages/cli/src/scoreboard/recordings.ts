import { globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { number, object, parseJson, string } from '../lib/json.ts';
import { out, v2 } from '../lib/paths.ts';
import { commit } from '../runner/results.ts';

const folder = resolve(v2, 'recordings');
/** What the last replay of each group on the new panel found in this slot. */
const measuredFile = resolve(out, 'results/identical.json');

/** How many recordings of a group are identical, and at which commit that was counted. */
export interface Measured {
  readonly commit: string;
  readonly same: number;
  readonly all: number;
}

/** How many recordings each group has: each begins with a line of its own. */
function recorded(): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const file of globSync('*/*.txt', { cwd: folder }).sort()) {
    const count = readFileSync(resolve(folder, file), 'utf8').match(/^=== /gm)?.length ?? 0;
    counts.set(dirname(file), (counts.get(dirname(file)) ?? 0) + count);
  }
  return counts;
}

function readMeasured(): ReadonlyMap<string, Measured> {
  let text: string;
  try {
    text = readFileSync(measuredFile, 'utf8');
  } catch {
    return new Map();
  }
  return new Map(
    Object.entries(object(parseJson(text), 'identical.json')).map(([group, value]) => {
      const one = object(value, group);
      return [
        group,
        { commit: string(one['commit'], group), same: number(one['same'], group), all: number(one['all'], group) },
      ];
    }),
  );
}

/** Keeps what a replay of whole groups found, for `panel status`. */
export function keepIdentical(groups: ReadonlyMap<string, Omit<Measured, 'commit'>>): void {
  const now = [...groups].map(([group, counts]) => [group, { ...counts, commit: commit() }] as const);
  mkdirSync(dirname(measuredFile), { recursive: true });
  writeFileSync(measuredFile, JSON.stringify(Object.fromEntries([...readMeasured(), ...now])));
}

/** What the scoreboard says: a number only for what was counted at this commit, and the groups that were not. */
export function writeIdentical(
  groups: ReadonlyMap<string, number>,
  measured: ReadonlyMap<string, Measured>,
  now: string,
): string {
  const total = [...groups.values()].reduce((sum, count) => sum + count, 0);
  const known = [...groups].flatMap(([group, all]) => {
    const one = measured.get(group);
    return one?.commit === now && one.all === all ? [{ group, ...one }] : [];
  });
  const missing = [...groups.keys()].filter((group) => !known.some((one) => one.group === group));
  if (known.length === 0) return `not measured, ${total} recorded; run \`panel check recordings all\``;
  const [same, all] = [known.reduce((sum, one) => sum + one.same, 0), known.reduce((sum, one) => sum + one.all, 0)];
  return [
    `${same} of ${all}`,
    ...(missing.length > 0
      ? [` in ${known.map(({ group }) => group).join(', ')}; not measured: ${missing.join(', ')}`]
      : []),
    ...(now.endsWith('-dirty') ? [', files may have changed since'] : []),
  ].join('');
}

export const identicalRecordings = (): string => writeIdentical(recorded(), readMeasured(), commit());

/** The recorder counts them; the check `recordings` makes sure that every other line has a reason. */
export function coveredLines(): string {
  const [, covered, all] =
    /^covered (\d+) of (\d+) lines$/m.exec(readFileSync(resolve(folder, 'coverage.txt'), 'utf8')) ?? [];
  if (covered === undefined || all === undefined) throw new Error('coverage.txt does not say how many lines ran');
  return `${covered}/${all} lines; not-covered.txt has the others`;
}
