import {
  baselineDefinitions,
  baselineTables,
  compareDefinitions,
  createThrowaway,
  definitionsOf,
  faultsOf,
  inSession,
  MigrationError,
  readMigrations,
  readStructure,
  testServer,
} from '@panel/db/tools';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { committedTypes, freshTypes, renewedFolder } from '../../commands/db/types.ts';
import type { Check } from '../../runner/check.ts';
import { compareLines } from './lines.ts';

/** What the baseline gives an empty database, against the committed list of definitions. */
async function compareBaseline() {
  const { options, drop } = await createThrowaway(testServer(), { baseline: true, migrations: [] });
  try {
    return compareDefinitions(baselineDefinitions(), definitionsOf(await inSession(options, readStructure)));
  } finally {
    await drop();
  }
}

const check: Check = {
  name: 'database',
  goal: 'the baseline builds the committed structure, the table types match it, and the migrations only add',
  needs: [],
  async run() {
    let files;
    try {
      files = readMigrations();
    } catch (error) {
      if (!(error instanceof MigrationError)) throw error;
      return { passed: 0, total: 1, differences: [error.message] };
    }
    const statements = files.reduce((sum, file) => sum + file.statements.length, 0);
    const faults = faultsOf(files, baselineTables());
    const structure = await compareBaseline();
    const total = structure.total + statements;
    const differences = [...faults, ...structure.differences.map((line) => `baseline/schema.sql: ${line}`)];
    if (faults.length > 0) {
      // such migrations are not applied to anything, so there are no fresh types to compare with
      return { passed: Math.max(0, total - differences.length), total, differences, note: 'types not compared' };
    }

    const fresh = await freshTypes();
    const types = compareLines(readFileSync(committedTypes, 'utf8'), fresh.text);
    if (types.length > 0) {
      mkdirSync(renewedFolder, { recursive: true });
      writeFileSync(resolve(renewedFolder, 'tables.ts'), fresh.text);
      differences.push(
        'to renew the types: cp v2/.out/database/tables.ts v2/packages/db/src/schema/tables.ts',
        ...types.map((line) => `schema/tables.ts: ${line}`),
      );
    }
    const all = total + fresh.columns;
    return {
      passed: Math.max(0, all - structure.differences.length - types.length),
      total: all,
      differences,
      note: `${fresh.tables} tables, ${fresh.columns} columns, ${files.length} migrations`,
    };
  },
};
export default check;
