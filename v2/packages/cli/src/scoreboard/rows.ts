import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { v2 } from '../lib/paths.ts';
import { tableRows } from './table.ts';

export interface Row {
  readonly title: string;
  /** What to show, read from a file each time. Undefined while nothing measures it: a number is never made up. */
  readonly read?: () => string;
}

// One line per row. The task that builds a source adds its `read`.
export const rows: readonly Row[] = [
  { title: 'ledger rows closed' },
  { title: 'recordings identical' },
  { title: 'old code covered by recordings' },
  {
    title: 'deliberate differences',
    read: () => String(tableRows(readFileSync(resolve(v2, 'docs/differences.md'), 'utf8'))),
  },
  { title: 'open decisions' },
];
