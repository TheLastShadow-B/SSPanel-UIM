import { checksumOfText } from './checksums.ts';
import { FormatError } from './format.ts';

// Which lines of the old code ran while recording. v2/recordings/coverage.txt holds the result, and
// v2/recordings/not-covered.txt says why the rest did not run.

/** Lines by file. */
export type LinesOf = ReadonlyMap<string, ReadonlySet<number>>;

export interface Coverage {
  readonly commit: string;
  readonly seed: number;
  /** The lines that can run. */
  readonly lines: LinesOf;
  /** The lines that ran, by group of recordings. */
  readonly ran: ReadonlyMap<string, LinesOf>;
}

const sorted = (lines: Iterable<number>): number[] => [...lines].sort((a, b) => a - b);

/** `3-5,9`. Lines that cannot run do not break a range, so `known` has all that can. */
export function writeRanges(lines: ReadonlySet<number>, known: ReadonlySet<number>): string {
  const parts: [number, number][] = [];
  let open = false;
  for (const line of sorted(known)) {
    const last = parts.at(-1);
    if (!lines.has(line)) open = false;
    else if (open && last) last[1] = line;
    else {
      parts.push([line, line]);
      open = true;
    }
  }
  return parts.map(([from, to]) => (from === to ? String(from) : `${from}-${to}`)).join(',');
}

export function readRanges(text: string, known: ReadonlySet<number>): Set<number> {
  const lines = new Set<number>();
  for (const part of text.split(',')) {
    const [, from, to = from] = /^(\d+)(?:-(\d+))?$/.exec(part) ?? [];
    const within = [...known].filter((line) => line >= Number(from) && line <= Number(to));
    if (within.length === 0) throw new FormatError(`no line that can run in "${part}"`);
    for (const line of within) lines.add(line);
  }
  return lines;
}

export function writeCoverage({ commit, seed, lines, ran }: Coverage): string {
  const all = [...lines].flatMap(([file, can]) =>
    [...can].map((line) => [...ran.values()].some((of) => of.get(file)?.has(line))),
  );
  const covered = `covered ${all.filter(Boolean).length} of ${all.length} lines`;
  const head = ['coverage 1', `commit ${commit}`, `seed ${seed}`, covered];
  const out: string[] = [];
  // by name, because a file is read from its beginning, and its first group need not be the first of all
  const groups = [...ran].sort(([a], [b]) => (a < b ? -1 : 1));
  for (const [file, can] of lines) {
    out.push('', `=== ${file}`, `lines ${can.size === 0 ? 'none' : sorted(can).join(',')}`);
    for (const [group, files] of groups) {
      const seen = files.get(file);
      if (seen && seen.size > 0) out.push(`ran ${group} ${writeRanges(seen, can)}`);
    }
  }
  // it goes over everything else in the file, so that a line changed by hand is noticed
  return `${[...head, `checksum ${checksumOfText([...head, ...out].join('\n'))}`, ...out].join('\n')}\n`;
}

export function readCoverage(text: string): Coverage {
  const [head = '', ...blocks] = text.trimEnd().split('\n\n');
  const [, commit = '', seed = ''] =
    /^coverage 1\ncommit ([0-9a-f]{40})\nseed (\d+)\ncovered \d+ of \d+ lines\nchecksum [0-9a-f]{16}$/.exec(head) ??
    fail('the first lines are not as they should be');
  const lines = new Map<string, ReadonlySet<number>>();
  const ran = new Map<string, Map<string, ReadonlySet<number>>>();
  for (const block of blocks) {
    const [first = '', second = '', ...rest] = block.split('\n');
    const [, file = ''] = /^=== (\S+)$/.exec(first) ?? fail(`"${first}" names no file`);
    const [, numbers = ''] = /^lines (none|\d[\d,]*)$/.exec(second) ?? fail(`${file} has no lines`);
    const can = new Set(numbers === 'none' ? [] : numbers.split(',').map(Number));
    lines.set(file, can);
    for (const line of rest) {
      const [, group = '', ranges = ''] = /^ran (\S+) (\S+)$/.exec(line) ?? fail(`"${line}" is nothing that is known`);
      const files = ran.get(group) ?? new Map<string, ReadonlySet<number>>();
      ran.set(group, files.set(file, readRanges(ranges, can)));
    }
  }
  const coverage = { commit, seed: Number(seed), lines, ran };
  if (writeCoverage(coverage) !== text) fail('this is not how the recorder writes it');
  return coverage;
}

function fail(what: string): never {
  throw new FormatError(what);
}

/** Lines of not-covered.txt: `<file>:<lines> <reason>`. */
export function readNotCovered(text: string, lines: LinesOf): Map<string, Map<number, string>> {
  const reasons = new Map<string, Map<number, string>>();
  for (const line of text.split('\n')) {
    if (line === '' || line.startsWith('#')) continue;
    const [, file = '', ranges = '', reason = ''] =
      /^(\S+?):([\d,-]+) (\S.*)$/.exec(line) ?? fail(`"${line}" does not say which lines, and why`);
    const can = lines.get(file) ?? fail(`${file} is not in coverage.txt`);
    const known = reasons.get(file) ?? new Map<number, string>();
    for (const number of readRanges(ranges, can)) known.set(number, reason);
    reasons.set(file, known);
  }
  return reasons;
}

export interface Verdict {
  readonly file: string;
  readonly total: number;
  readonly covered: number;
  readonly excused: number;
  /** Lines that did not run and that nobody gave a reason for. */
  readonly missing: ReadonlySet<number>;
  /** Lines with a reason why they do not run, which run. */
  readonly stale: ReadonlySet<number>;
}

export function judge({ lines, ran }: Coverage, notCovered: string): readonly Verdict[] {
  const reasons = readNotCovered(notCovered, lines);
  return [...lines].map(([file, can]) => {
    const seen = new Set([...ran.values()].flatMap((files) => [...(files.get(file) ?? [])]));
    const known = reasons.get(file) ?? new Map<number, string>();
    const left = [...can].filter((line) => !seen.has(line));
    return {
      file,
      total: can.size,
      covered: can.size - left.length,
      excused: left.filter((line) => known.has(line)).length,
      missing: new Set(left.filter((line) => !known.has(line))),
      stale: new Set([...known.keys()].filter((line) => seen.has(line))),
    };
  });
}
