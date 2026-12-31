import { fileOf, groupOf } from './choose.ts';
import type { Part } from './compare/difference.ts';
import type { Outcome } from './replay.ts';

const isIdentical = ({ differences }: Outcome): boolean => differences.length === 0;

/** More parts than this are counted by group instead of by file, so that the differences keep their place. */
const mostParts = 16;

/** How many recordings are identical, for each file or each group. */
export function countLines(outcomes: readonly Outcome[]): readonly string[] {
  const files = new Set(outcomes.map(({ name }) => fileOf(name)));
  const partOf = files.size > mostParts ? groupOf : fileOf;
  const parts = new Map<string, { same: number; all: number }>();
  for (const outcome of outcomes) {
    const part = parts.get(partOf(outcome.name)) ?? { same: 0, all: 0 };
    parts.set(partOf(outcome.name), { same: part.same + (isIdentical(outcome) ? 1 : 0), all: part.all + 1 });
  }
  const width = Math.max(...[...parts.keys()].map((name) => name.length));
  return [...parts].map(
    ([name, { same, all }]) => `${name.padEnd(width)}  ${String(same).padStart(4)} of ${all} identical`,
  );
}

const words: Readonly<Record<Part, string>> = {
  setup: 'cannot be set up',
  status: 'status',
  header: 'a header',
  body: 'the body',
  row: 'a row',
  'exit code': 'exit code',
};

/** What is different first, over all recordings: `status 870, the body 4`. */
export function firstParts(outcomes: readonly Outcome[]): string {
  const counts = new Map<string, number>();
  for (const { differences } of outcomes) {
    const [first] = differences;
    if (first) counts.set(words[first.part], (counts.get(words[first.part]) ?? 0) + 1);
  }
  return [...counts].map(([word, count]) => `${word} ${count}`).join(', ');
}

/** The lines about one recording that is different: with its first difference, or with all of them. */
export function describe({ name, about, differences, remarks }: Outcome, whole = false): readonly string[] {
  const shown = whole ? differences : differences.slice(0, 1);
  const more = differences.length - shown.length;
  return [
    `${name}: ${about}`,
    ...shown.flatMap(({ lines: [first = '', ...rest] }) => [first, ...rest.map((line) => `  ${line}`)]),
    ...remarks,
    ...(more > 0 ? [`and ${more} more ${more === 1 ? 'difference' : 'differences'} in this recording`] : []),
  ];
}
