import {
  ChoiceError,
  choose,
  countLines,
  describe,
  firstParts,
  groupOf,
  readRecordings,
  replay,
  type Chain,
  type Outcome,
  type Subject,
} from '@panel/replay';
import type { Report } from '../../runner/check.ts';
import { keepIdentical } from '../../scoreboard/recordings.ts';

/** `fault` is there when the test server is meant, and empty when it has to do everything right. */
export function readArguments(args: readonly string[]): { readonly names: readonly string[]; readonly fault?: string } {
  const [names, options] = [args.filter((arg) => !arg.startsWith('--')), args.filter((arg) => arg.startsWith('--'))];
  const [, fault = ''] = /^--test-server(?:=(.+))?$/.exec(options[0] ?? '') ?? [];
  if (options.length > 1 || (options.length === 1 && !/^--test-server(=.+)?$/.test(options[0] ?? ''))) {
    throw new ChoiceError(`unknown option ${options.join(' ')}; there is --test-server and --test-server=<fault>`);
  }
  if (names.length === 0) throw new ChoiceError('name a group, or the beginning of a name, or say "all"');
  return { names, ...(options.length === 1 && { fault }) };
}

/** The groups of which every recording was sent, with their counts. */
function wholeGroups(all: readonly Chain[], outcomes: readonly Outcome[]): Map<string, { same: number; all: number }> {
  const found = new Map<string, { same: number; all: number }>();
  for (const group of new Set(outcomes.map(({ name }) => groupOf(name)))) {
    const own = outcomes.filter(({ name }) => groupOf(name) === group);
    const there = all.flatMap(({ steps }) => steps).filter(({ name }) => groupOf(name) === group);
    if (own.length !== there.length) continue;
    found.set(group, { same: own.filter(({ differences }) => differences.length === 0).length, all: own.length });
  }
  return found;
}

/** Sends these recordings to a panel. What is counted is recordings: one is identical or it is not. */
export async function replayed(names: readonly string[], subject: Subject): Promise<Report> {
  const all = readRecordings();
  const outcomes = await replay(choose(all, names), subject);
  if (subject.isNewPanel) keepIdentical(wholeGroups(all, outcomes));
  const different = outcomes.filter(({ differences }) => differences.length > 0);
  const lenient = outcomes.filter(({ lessStrict }) => lessStrict).length;
  return {
    passed: outcomes.length - different.length,
    total: outcomes.length,
    counts: [
      ...countLines(outcomes),
      ...(different.length > 0 ? [`what is different first: ${firstParts(outcomes)}`] : []),
    ],
    heading: `where ${subject.title} answers or changes its database in another way than the old panel did`,
    differences: different.map((outcome) => ({ lines: describe(outcome), full: describe(outcome, true) })),
    note: `${subject.title}${lenient > 0 ? `; ${lenient} compared less strictly, see less-strict.ts` : ''}`,
  };
}
