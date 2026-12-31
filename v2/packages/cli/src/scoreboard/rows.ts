import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { closedRows } from '../checks/ledger/ledger.ts';
import { v2 } from '../lib/paths.ts';
import { coveredLines, recordingCount } from './recordings.ts';
import { tableRows } from './table.ts';

export interface Row {
  readonly title: string;
  /** What to show, read from a file each time. Undefined while nothing measures it: a number is never made up. */
  readonly read?: () => string;
}

// One line per row. The task that builds a source adds its `read`.
export const rows: readonly Row[] = [
  { title: 'ledger rows closed', read: () => closedRows() },
  {
    title: 'recordings identical',
    // the replay against the new panel will say how many of them are
    read: () => `not compared yet; ${recordingCount()} recorded`,
  },
  { title: 'old code covered by recordings', read: () => coveredLines() },
  {
    title: 'deliberate differences',
    read: () => String(tableRows(readFileSync(resolve(v2, 'docs/differences.md'), 'utf8'))),
  },
  { title: 'open decisions' },
];
