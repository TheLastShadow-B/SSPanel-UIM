import {
  checksumOf,
  checksumsFile,
  committedSeed,
  factsOf,
  falseShows,
  groups as allGroups,
  judgeCoverage,
  plannedOf,
  readChecksums,
  readCoverage,
  readFile,
  readVersions,
  required,
  writeRanges,
  writeRequest,
  type Checksums,
  type Group,
  type PlannedRecording,
  type Recording,
  type RecordingFile,
} from '@panel/recorder';
import { checksum, makeDataset } from '@panel/dataset';
import { readOldTexts } from '../private/old-texts.ts';
import type { Files } from './files.ts';
import { outside, written } from './outside.ts';

export interface Verdict {
  readonly passed: number;
  readonly total: number;
  readonly differences: readonly string[];
  readonly recordings: number;
  /** How many recordings show each of the required cases. */
  readonly shown: ReadonlyMap<string, number>;
}

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** What a case says about its recording, and how a person calls it. */
const said = {
  about: 'another about',
  clock: 'another clock',
  zone: 'another zone',
  config: 'other settings of config.php',
  settings: 'other settings',
  after: 'another start',
  waits: 'another time to wait',
  client: 'another client',
  times: 'another number of times',
} as const;

const askedIn = (one: Recording): readonly string[] =>
  'job' in one ? [`job ${one.job}`] : writeRequest(one.request);

/** What the case asks. A request that is made from an earlier answer of the file is made from the recorded one. */
function askedBy(plan: PlannedRecording, file: string, recorded: ReadonlyMap<string, Recording>): readonly string[] {
  if (plan.job !== undefined) return [`job ${plan.job}`];
  if (typeof plan.request !== 'function') return plan.request ? writeRequest(plan.request) : [];
  const request = plan.request((name) => {
    const earlier = recorded.get(`${file}/${name}`);
    if (!earlier || !('answer' in earlier)) throw new Error(`there is no answer "${name}" to make the request from`);
    return earlier.answer;
  });
  return writeRequest(request);
}

/** In what a recording is not what its case says, one text for each thing. */
function strayed(
  one: Recording,
  plan: PlannedRecording,
  file: string,
  recorded: ReadonlyMap<string, Recording>,
): readonly string[] {
  const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
  const found = Object.entries(said).flatMap(([key, text]) =>
    same(Reflect.get(plan, key), Reflect.get(one, key)) ? [] : [`its case has ${text}`],
  );
  if ((plan.counts ?? false) !== (one.counts !== undefined)) found.push('its case says otherwise whether to read what is counted');
  if (!same([...plan.shows, ...(isError(one) ? ['error-500'] : [])], one.shows)) found.push('its case shows other things');
  try {
    const [wanted, there] = [askedBy(plan, file, recorded), askedIn(one)];
    const at = Array.from({ length: Math.max(wanted.length, there.length) }, (_, index) => index).find(
      (index) => wanted[index] !== there[index],
    );
    const line = (lines: readonly string[]): string => {
      const text = lines[at ?? 0];
      return text === undefined ? 'nothing' : `"${text.length > 120 ? `${text.slice(0, 120)}…` : text}"`;
    };
    if (at !== undefined) found.push(`its case asks something else: ${line(wanted)}, and here is ${line(there)}`);
  } catch (error) {
    found.push(message(error));
  }
  return found;
}

/** What the check goes by; a test may put something else in its place. */
export interface Rules {
  /** The seed that the recordings must be made from. */
  readonly seed?: number;
  readonly groups?: readonly Group[];
}

/** Everything about the recordings that can be known without the old panel. */
export function judge(files: Files, { seed = committedSeed(), groups = allGroups }: Rules = {}): Verdict {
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
  let sums: Checksums = new Map();
  try {
    sums = readChecksums(files.get(checksumsFile) ?? '');
    expect(checksumsFile, []);
  } catch (error) {
    expect(checksumsFile, [message(error)]);
  }
  /** The names of all recordings that were read, or that belong to a file that could not be. */
  const known = new Set<string>();

  for (const group of groups) {
    const { size } = group;
    const dataset = makeDataset(seed, size);
    const facts = factsOf(dataset);
    const origin = { ...made, size, dataset: checksum(dataset) };
    for (const file of group.files) {
      const path = `${group.name}/${file.name}.txt`;
      left.delete(path);
      const text = files.get(path);
      const giveUp = (what: string): void => {
        expect(path, [what]);
        // the file says it for all that stand in it
        for (const name of sums.keys()) if (name.startsWith(`${group.name}/${file.name}/`)) known.add(name);
      };
      if (text === undefined) {
        giveUp('the file is not there');
        continue;
      }
      let read: RecordingFile;
      try {
        read = readFile(text);
      } catch (error) {
        giveUp(message(error));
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
      const recorded = new Map(read.recordings.map((one) => [one.name, one]));
      const seen = new Set<string>();
      for (const one of read.recordings) {
        recordings++;
        const plan = planned.get(one.name);
        for (const show of one.shows) shown.set(show, (shown.get(show) ?? 0) + 1);
        const name = `${group.name}/${one.name}`;
        const sum = sums.get(name);
        expect(name, [
          ...(sum === undefined
            ? [`${checksumsFile} does not list it`]
            : sum === checksumOf(one)
              ? []
              : [`it is not what the recorder wrote; ${checksumsFile} has another checksum for it`]),
          ...(plan === undefined ? ['no case makes this recording'] : strayed(one, plan, file.name, recorded)),
          ...falseShows(one, facts).map((show) => `it says that it shows "${show}", and it does not`),
          ...(seen.has(one.name) ? ['it is there twice'] : []),
        ]);
        seen.add(one.name);
        known.add(name);
      }
      for (const name of planned.keys()) if (!seen.has(name)) expect(`${group.name}/${name}`, ['it was not recorded']);
    }
  }
  for (const name of sums.keys()) if (!known.has(name)) expect(name, [`${checksumsFile} lists it, and it is not there`]);
  for (const [name, count] of shown) {
    const listed = Object.hasOwn(required, name);
    expect(`the case "${name}"`, !listed ? ['required.ts does not have it'] : count === 0 ? ['no recording shows it'] : []);
  }
  expect('coverage.txt', coverageFaults(files, made));
  for (const own of ['coverage.txt', 'not-covered.txt', checksumsFile]) left.delete(own);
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
