import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { escape } from 'mysql2';
import { quoteName, type Session } from '../connection/session.ts';
import {
  definitionsOf,
  readDefinitions,
  tableNames,
  writeDefinitions,
  type Definitions,
  type Structure,
} from '../structure/structure.ts';

/** What `db_version` in the table `config` says in a database that has the structure of the baseline. */
export const baselineVersion = '2026121601';

/**
 * - `schema.sql`: the statements that create the tables.
 * - `data.sql`: the rows that the old migrations put into an empty database.
 * - `structure.txt`: the same structure as schema.sql, one line for each definition, to compare it with.
 */
export type BaselineFiles = Readonly<Record<'schema.sql' | 'data.sql' | 'structure.txt', string>>;

export const baselineFolder = resolve(import.meta.dirname, '../../baseline');
const read = (name: keyof BaselineFiles): string => readFileSync(resolve(baselineFolder, name), 'utf8');

export const baselineFiles = (): BaselineFiles => ({
  'schema.sql': read('schema.sql'),
  'data.sql': read('data.sql'),
  'structure.txt': read('structure.txt'),
});

export const baselineDefinitions = (): Definitions => readDefinitions(read('structure.txt'));

/** The names of the old panel's tables. */
export const baselineTables = (): ReadonlySet<string> =>
  new Set([...read('schema.sql').matchAll(/^CREATE TABLE `(\w+)`/gm)].map(([, name = '']) => name));

/** Gives an empty database the structure and the rows. The session must allow several statements in one call. */
export async function applyBaseline(session: Session): Promise<void> {
  await session.run(read('schema.sql'));
  await session.run(read('data.sql'));
}

const header = (what: string): string => `-- ${what}
-- Written by v2/tools/reference/check-schema.sh from the database that the old migrations build. Do not edit.
`;

/** Writes the baseline for the database that the old migrations have built. */
export async function writeBaseline(session: Session, structure: Structure): Promise<BaselineFiles> {
  const [other] = structure.others.keys();
  if (other !== undefined) throw new Error(`the baseline can only hold tables, and there is the ${other}`);
  let data = header('The rows that the old migrations put into an empty database.');
  for (const table of await tableNames(session)) {
    const rows = await session.rows(`SELECT * FROM ${quoteName(table)} ORDER BY 1`);
    const [first] = rows;
    if (!first) continue;
    const columns = Object.keys(first).map(quoteName).join(', ');
    const lines = rows.map(
      (row) =>
        `  (${Object.values(row)
          .map((value) => escape(value))
          .join(', ')})`,
    );
    data += `\nINSERT INTO ${quoteName(table)} (${columns}) VALUES\n${lines.join(',\n')};\n`;
  }
  const statements = [...structure.tables.values()].map((statement) => `\n${statement};\n`);
  return {
    'schema.sql': header('The tables of the old panel.') + statements.join(''),
    'data.sql': data,
    'structure.txt': writeDefinitions(definitionsOf(structure)),
  };
}
