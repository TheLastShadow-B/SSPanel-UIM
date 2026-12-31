import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { v2 } from '../../lib/paths.ts';

export const folder = 'v2/docs/ledger';

export const columns = ['kind', 'key', 'what', 'old_code', 'area', 'decision', 'new_code', 'check', 'status'] as const;
export type Row = Readonly<Record<(typeof columns)[number], string>> & { readonly line: number };

/** What the check finds in the old code by itself: here it knows when a row is missing. */
export const readKinds = [
  'route',
  'setting',
  'config',
  'email',
  'email-part',
  'page',
  'command',
  'subcommand',
  'job',
] as const;
export type ReadKind = (typeof readKinds)[number];
/** What only a person can find by reading: here it checks the form, and that the old file and line exist. */
export const foundKinds = ['address', 'effect', 'external', 'bot', 'mail', 'notice'] as const;
export const kinds: readonly string[] = [...readKinds, ...foundKinds];

/** The milestones that build something. */
export const areas: Readonly<Record<string, string>> = {
  M1: 'node and subscription interfaces',
  M2: 'sign-in and node list',
  M4: 'nodes',
  M5: 'accounts',
  M6: 'customer home',
  M7: 'money',
  M8: 'tickets',
  M9: 'operator pages',
  M10: 'background work',
};
export const decisions: readonly string[] = ['rebuild', 'rebuild changed', 'drop', 'not applicable'];
export const statuses: readonly string[] = ['open', 'closed'];

export interface LedgerFile {
  readonly name: string;
  readonly text: string;
}

export const ledgerFiles = (): LedgerFile[] => {
  const path = resolve(v2, 'docs/ledger');
  if (!existsSync(path)) return [];
  const names = readdirSync(path).sort();
  return names.map((name) => ({ name, text: readFileSync(resolve(path, name), 'utf8') }));
};

export interface Parsed {
  readonly rows: readonly Row[];
  /** Lines that are not a row at all, each with its place. */
  readonly problems: readonly string[];
}

/** Reads one file of the ledger. A line that does not have the nine columns is a problem, not a row. */
export function parse({ name, text }: LedgerFile): Parsed {
  const rows: Row[] = [];
  const problems: string[] = [];
  const lines = text.split('\n');
  if (lines.pop() !== '') problems.push(`${name}: the last line does not end`);
  if (lines[0] !== columns.join('\t')) problems.push(`${name}:1: the first line does not name the columns`);
  for (const [index, line] of lines.entries()) {
    if (index === 0) continue;
    const cells = line.split('\t');
    const [kind, key, what, old_code, area, decision, new_code, check, status] = cells;
    if (
      cells.length !== columns.length ||
      kind === undefined ||
      key === undefined ||
      what === undefined ||
      old_code === undefined ||
      area === undefined ||
      decision === undefined ||
      new_code === undefined ||
      check === undefined ||
      status === undefined
    ) {
      problems.push(`${name}:${index + 1}: ${cells.length} columns instead of ${columns.length}`);
      continue;
    }
    rows.push({ line: index + 1, kind, key, what, old_code, area, decision, new_code, check, status });
  }
  return { rows, problems };
}

/** For the scoreboard. */
export function closedRows(files: readonly LedgerFile[] = ledgerFiles()): string {
  const rows = files.flatMap((file) => parse(file).rows);
  if (rows.length === 0) throw new Error(`there are no rows in ${folder}`);
  return `${rows.filter(({ status }) => status === 'closed').length} of ${rows.length}`;
}
