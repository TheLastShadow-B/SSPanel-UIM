import {
  areas,
  decisions,
  folder,
  foundKinds,
  kinds,
  parse,
  readKinds,
  statuses,
  type LedgerFile,
  type ReadKind,
  type Row,
} from './ledger.ts';
import type { Thing } from './old-code.ts';

export type OldCode = Readonly<Record<ReadKind, readonly Thing[]>>;

export interface World {
  /** The lines of a file of the repository, or undefined if there is no such file. */
  readonly lines: (path: string) => readonly string[] | undefined;
  readonly checks: readonly string[];
}

export interface Judgement {
  readonly rows: readonly Row[];
  readonly missing: readonly string[];
  readonly unknown: readonly string[];
  readonly malformed: readonly string[];
  readonly passed: number;
  readonly total: number;
}

const isReadKind = (kind: string): kind is ReadKind => readKinds.some((name) => name === kind);
const list = (text: string): string[] => (text === '' ? [] : text.split(', '));

/** What is wrong with the row itself, whatever the old code says. */
function form(row: Row): string[] {
  const wrong: string[] = [];
  const oneOf = (column: 'area' | 'decision' | 'status', allowed: readonly string[]): void => {
    if (!allowed.includes(row[column])) wrong.push(`${column} "${row[column]}" is not one of: ${allowed.join(', ')}`);
  };
  oneOf('area', Object.keys(areas));
  oneOf('decision', decisions);
  oneOf('status', statuses);
  if (row.key === '') wrong.push('it has no key');
  if (row.what === '') wrong.push('it does not say what it is');
  if (/\p{Script=Han}/u.test(row.what)) wrong.push('the description is not in English');
  if (Object.values(row).some((cell) => typeof cell === 'string' && cell !== cell.trim())) {
    wrong.push('a column starts or ends with a space');
  }

  const builds = row.decision === 'rebuild' || row.decision === 'rebuild changed';
  if (!builds && row.new_code !== '') wrong.push(`new_code is filled although the decision is "${row.decision}"`);
  if (row.status === 'closed') {
    if (row.check === '') wrong.push('it is closed without a check');
    if (builds && row.new_code === '') wrong.push('it is closed without new_code');
  }
  return wrong;
}

/** Names in the row that lead nowhere. */
function deadEnds(row: Row, world: World): string[] {
  const wrong: string[] = [];
  const [, path = '', line] = /^(.*?)(?::(\d+))?$/.exec(row.old_code) ?? [];
  const old = path.startsWith('v2/') ? undefined : world.lines(path);
  if (!old) wrong.push(`old_code "${row.old_code}" is not a file of the old panel`);
  else if (line !== undefined && !old[Number(line) - 1]?.trim()) wrong.push(`there is nothing at ${row.old_code}`);
  for (const file of list(row.new_code)) {
    if (!file.startsWith('v2/') || !world.lines(file)) wrong.push(`new_code "${file}" is not a file in v2/`);
  }
  for (const check of list(row.check)) {
    // a check may be followed by what it is asked to look at, as in `panel check <name> <part>`
    const [name = ''] = check.split(' ');
    if (!world.checks.includes(name)) wrong.push(`there is no check "${name}"`);
  }
  return wrong;
}

/** Compares the ledger with the old code. Every sentence starts with the row or the thing it is about. */
export function judge(files: readonly LedgerFile[], old: OldCode, world: World): Judgement {
  const missing: string[] = [];
  const unknown: string[] = [];
  const malformed: string[] = [];
  const all: Row[] = [];
  let good = 0;
  let broken = 0;

  const expected = new Map(kinds.map((kind) => [`${kind}.tsv`, kind]));
  for (const { name } of files) if (!expected.has(name)) malformed.push(`${name}: there is no such kind of row`);

  for (const [name, kind] of expected) {
    const file = files.find((one) => one.name === name);
    if (!file && foundKinds.some((found) => found === kind)) malformed.push(`${name}: this file is missing`);
    const { rows, problems } = file ? parse(file) : { rows: [], problems: [] };
    malformed.push(...problems);
    broken += problems.length;
    all.push(...rows);

    const things = new Map<string, Thing>();
    for (const thing of isReadKind(kind) ? old[kind] : []) {
      if (things.has(thing.key)) throw new Error(`the old code has the ${kind} "${thing.key}" twice`);
      things.set(thing.key, thing);
    }

    const seen = new Set<string>();
    let before: string | undefined;
    for (const row of rows) {
      const label = `${name}:${row.line}: ${kind} "${row.key}"`;
      const thing = things.get(row.key);
      const wrong = form(row);
      if (row.kind !== kind) wrong.push(`the kind "${row.kind}" does not belong in this file`);
      if (seen.has(row.key)) wrong.push('it has a second row');
      else if (before !== undefined && row.key < before) wrong.push(`it is not in order: it comes after "${before}"`);
      const nowhere = deadEnds(row, world);
      if (isReadKind(kind) && !thing) nowhere.unshift('the old code has no such thing');
      if (thing && row.old_code !== thing.at) wrong.push(`old_code is "${row.old_code}", but it is at ${thing.at}`);
      if (kind === 'route' && thing && (row.decision === 'not applicable') !== (thing.commentedOut === true)) {
        wrong.push(
          `the route is ${thing.commentedOut ? '' : 'not '}commented out, but the decision is "${row.decision}"`,
        );
      }
      seen.add(row.key);
      before = row.key;
      malformed.push(...wrong.map((text) => `${label}: ${text}`));
      unknown.push(...nowhere.map((text) => `${label}: ${text}`));
      if (wrong.length + nowhere.length === 0) good++;
    }
    for (const { key, at } of things.values()) {
      if (!seen.has(key)) missing.push(`${kind} "${key}" (${at}) has no row in ${folder}/${name}`);
    }
  }
  return { rows: all, missing, unknown, malformed, passed: good, total: all.length + missing.length + broken };
}

const count = (rows: readonly Row[], column: 'area' | 'kind' | 'status', names: readonly string[]): string =>
  names.map((name) => `${name} ${rows.filter((row) => row[column] === name).length}`).join(', ');

/** The counts in one line. */
export const brief = (rows: readonly Row[]): string =>
  [count(rows, 'status', statuses), count(rows, 'area', Object.keys(areas)), count(rows, 'kind', kinds)].join('; ');

/** The counts as a table: one line for each area, one column for each kind. */
export function table(rows: readonly Row[]): string {
  const line = (title: string, some: readonly Row[]): string[] => [
    title,
    ...kinds.map((kind) => String(some.filter((row) => row.kind === kind).length)),
    String(some.length),
    String(some.filter(({ status }) => status === 'closed').length),
  ];
  const lines = [
    ['area', ...kinds, 'all', 'closed'],
    ...Object.entries(areas).map(([area, title]) =>
      line(
        `${area} ${title}`,
        rows.filter((row) => row.area === area),
      ),
    ),
    line('all', rows),
  ];
  const widths = lines[0]?.map((_, column) => Math.max(...lines.map((cells) => (cells[column] ?? '').length))) ?? [];
  return lines
    .map((cells) =>
      cells
        .map((cell, column) => (column === 0 ? cell.padEnd(widths[0] ?? 0) : cell.padStart(widths[column] ?? 0)))
        .join('  '),
    )
    .join('\n');
}
