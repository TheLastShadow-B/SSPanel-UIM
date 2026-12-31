import {
  committedSeed,
  groups,
  judgeCoverage,
  plannedOf,
  readCoverage,
  readFile,
  readVersions,
  required,
  writeRanges,
  type Recording,
  type RecordingFile,
} from '@panel/recorder';
import { checksum, makeDataset } from '@panel/dataset';
import { readOldTexts } from '../private/old-texts.ts';
import { outside, written } from './outside.ts';

/** The files in v2/recordings: their text by their path from there. */
export type Files = ReadonlyMap<string, string>;

export interface Verdict {
  readonly passed: number;
  readonly total: number;
  readonly differences: readonly string[];
  readonly recordings: number;
  /** How many recordings show each of the required cases. */
  readonly shown: ReadonlyMap<string, number>;
}

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Everything about the recordings that can be known without the old panel. `seed` is the one they must be made from. */
export function judge(files: Files, seed = committedSeed()): Verdict {
  const differences: string[] = [];
  let [passed, total] = [0, 0];
  const expect = (what: string, wrong: readonly string[]): void => {
    total++;
    if (wrong.length === 0) passed++;
    differences.push(...wrong.map((text) => `${what}: ${text}`));
  };

  const made = { ...readVersions(), seed };
  const old = written(readOldTexts());
  const left = new Set(files.keys());
  const shown = new Map(Object.keys(required).map((name) => [name, 0]));
  let recordings = 0;

  for (const group of groups) {
    const { size } = group;
    const dataset = makeDataset(seed, size);
    const origin = { ...made, size, dataset: checksum(dataset) };
    for (const file of group.files) {
      const path = `${group.name}/${file.name}.txt`;
      left.delete(path);
      const text = files.get(path);
      if (text === undefined) {
        expect(path, ['the file is not there']);
        continue;
      }
      let read: RecordingFile;
      try {
        read = readFile(text);
      } catch (error) {
        expect(path, [message(error)]);
        continue;
      }
      const wanted = { ...origin, group: group.name };
      expect(path, [
        ...(['group', 'commit', 'seed', 'size', 'dataset'] as const)
          .filter((key) => read.origin[key] !== wanted[key])
          .map((key) => (key === 'dataset' ? 'the generator makes other data now' : `it names another ${key}`)),
        ...(JSON.stringify(read.origin.versions) === JSON.stringify(wanted.versions)
          ? []
          : ['it names other versions than versions.json']),
        ...outside(text, old).map(({ line, what }) => `line ${line} has ${what}`),
      ]);

      const planned = new Map(plannedOf(file, dataset).map((one) => [one.name, one]));
      const seen = new Set<string>();
      for (const one of read.recordings) {
        recordings++;
        const plan = planned.get(one.name);
        for (const show of one.shows) shown.set(show, (shown.get(show) ?? 0) + 1);
        const own = plan && [...plan.shows, ...(isError(one) ? ['error-500'] : [])];
        const same =
          plan !== undefined &&
          (['about', 'clock', 'zone', 'config', 'settings', 'after', 'client', 'times'] as const).every(
            (key) => JSON.stringify(plan[key]) === JSON.stringify(one[key]),
          ) &&
          JSON.stringify(own) === JSON.stringify(one.shows);
        expect(`${group.name}/${one.name}`, [
          ...(plan === undefined ? ['no case makes this recording'] : same ? [] : ['its case says something else now']),
          ...(seen.has(one.name) ? ['it is there twice'] : []),
        ]);
        seen.add(one.name);
      }
      for (const name of planned.keys()) if (!seen.has(name)) expect(`${group.name}/${name}`, ['it was not recorded']);
    }
  }
  for (const [name, count] of shown) {
    const known = Object.hasOwn(required, name);
    expect(`the case "${name}"`, !known ? ['required.ts does not have it'] : count === 0 ? ['no recording shows it'] : []);
  }
  expect('coverage.txt', coverageFaults(files, made));
  for (const known of ['coverage.txt', 'not-covered.txt']) left.delete(known);
  for (const path of left) expect(path, ['nothing makes this file']);
  return { passed, total, differences, recordings, shown };
}

const isError = (one: Recording): boolean => 'answer' in one && one.answer.status === 500;

function coverageFaults(files: Files, { commit, seed }: { readonly commit: string; readonly seed: number }): string[] {
  try {
    const coverage = readCoverage(files.get('coverage.txt') ?? '');
    return [
      ...(coverage.commit === commit && coverage.seed === seed ? [] : ['it belongs to other recordings']),
      ...judgeCoverage(coverage, files.get('not-covered.txt') ?? '').flatMap(({ file, missing, stale }) => {
        const lines = coverage.lines.get(file) ?? new Set();
        return [
          ...(missing.size > 0
            ? [`${file}:${writeRanges(missing, lines)} did not run, and not-covered.txt does not say why`]
            : []),
          ...(stale.size > 0 ? [`${file}:${writeRanges(stale, lines)} ran, and not-covered.txt says that it does not`] : []),
        ];
      }),
    ];
  } catch (error) {
    return [message(error)];
  }
}
