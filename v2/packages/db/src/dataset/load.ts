import { escape } from 'mysql2';
import { baselineVersion } from '../baseline/baseline.ts';
import type { DatabaseOptions } from '../connection/options.ts';
import { inSession, quoteName, usualMode, type Session } from '../connection/session.ts';
import { ownTable, tableNames } from '../structure/structure.ts';
import { DatasetError, type Dataset, type DatasetTable } from './dataset.ts';

/** How long one INSERT may become, in characters. The server refuses statements over 16 MB. */
const statementLength = 1_000_000;

export interface Loaded {
  readonly rows: number;
  /** Tables that the dataset does not name and that hold rows. They were left as they are. */
  readonly untouched: readonly string[];
}

async function checkFit(session: Session, { tables }: Dataset): Promise<void> {
  const known = new Set<string>();
  for (const { name, col } of await session.rows(
    'SELECT table_name AS name, column_name AS col FROM information_schema.columns WHERE table_schema = DATABASE()',
  )) {
    known.add(String(name)).add(`${String(name)}.${String(col)}`);
  }
  for (const { table, columns, rows } of tables) {
    if (table === ownTable) throw new DatasetError(`${ownTable} belongs to the program that runs the migrations`);
    for (const name of [table, ...columns.map((column) => `${table}.${column}`)]) {
      if (!known.has(name)) throw new DatasetError(`the database has no ${name}`);
    }
    if (table !== 'config') continue;
    const [item, value] = [columns.indexOf('item'), columns.indexOf('value')];
    if (!rows.some((row) => row[item] === 'db_version' && row[value] === baselineVersion)) {
      throw new DatasetError(`config must have the item db_version with the value ${baselineVersion}`);
    }
  }
}

async function fill(session: Session, { table, columns, rows }: DatasetTable): Promise<void> {
  const start = `INSERT INTO ${quoteName(table)} (${columns.map(quoteName).join(', ')}) VALUES `;
  let parts: string[] = [];
  let length = 0;
  const flush = async (): Promise<void> => {
    if (parts.length === 0) return;
    const { warnings } = await session.run(start + parts.join(','));
    if (warnings > 0) {
      const [first] = await session.rows('SHOW WARNINGS LIMIT 1');
      throw new DatasetError(`${table} has a value that the database had to change (${String(first?.['Code'])})`);
    }
    parts = [];
    length = 0;
  };
  for (const row of rows) {
    const part = `(${row.map((value) => escape(value)).join(',')})`;
    if (length + part.length > statementLength) await flush();
    parts.push(part);
    length += part.length;
  }
  await flush();
}

/**
 * Puts a dataset into a database that has the tables. Afterwards each table that the dataset names holds its
 * rows and no others, whatever was in it before. When it fails, those tables may be half filled.
 */
export function loadDataset(options: DatabaseOptions, dataset: Dataset): Promise<Loaded> {
  return inSession(options, async (session) => {
    await checkFit(session, dataset);
    // the id 0 is an id, not a request for the next one
    await session.run(`SET SESSION sql_mode = '${usualMode},NO_AUTO_VALUE_ON_ZERO', foreign_key_checks = 0`);
    for (const { table } of dataset.tables) await session.run(`TRUNCATE TABLE ${quoteName(table)}`);
    await session.run('START TRANSACTION');
    for (const table of dataset.tables) await fill(session, table);
    await session.run('COMMIT');

    const named = new Set(dataset.tables.map(({ table }) => table));
    const untouched: string[] = [];
    for (const name of await tableNames(session)) {
      if (named.has(name)) continue;
      if ((await session.value(`SELECT EXISTS (SELECT 1 FROM ${quoteName(name)})`)) === 1) untouched.push(name);
    }
    return { rows: dataset.tables.reduce((sum, { rows }) => sum + rows.length, 0), untouched };
  });
}
