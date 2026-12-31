import { generateTables, inSession, readMigrations, testServer, createThrowaway } from '@panel/db/tools';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { format, resolveConfig } from 'prettier';
import { out, v2 } from '../../lib/paths.ts';

export const committedTypes = resolve(v2, 'packages/db/src/schema/tables.ts');
export const renewedFolder = resolve(out, 'database');

/** The types of the tables as they are after the baseline and all migrations, formatted like the rest of the code. */
export async function freshTypes(): Promise<{ text: string; tables: number; columns: number }> {
  const { options, drop } = await createThrowaway(testServer(), { baseline: true, migrations: readMigrations() });
  try {
    const { text, tables, columns } = await inSession(options, generateTables);
    const style = { ...(await resolveConfig(committedTypes)), filepath: committedTypes };
    return { text: await format(text, style), tables, columns };
  } finally {
    await drop();
  }
}

export async function types(): Promise<number> {
  const { text, tables, columns } = await freshTypes();
  mkdirSync(renewedFolder, { recursive: true });
  writeFileSync(resolve(renewedFolder, 'tables.ts'), text);
  console.log(
    `${tables} tables, ${columns} columns; to use it: cp v2/.out/database/tables.ts v2/packages/db/src/schema/tables.ts`,
  );
  return 0;
}
