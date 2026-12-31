/** The rows of one table. A value is the text that MariaDB prints for it, or null. */
export interface DatasetTable {
  readonly table: string;
  readonly columns: readonly string[];
  readonly rows: readonly (readonly (string | null)[])[];
}

/** The content of a database, or of some of its tables. v2/docs/database.md describes the format. */
export interface Dataset {
  readonly tables: readonly DatasetTable[];
}

/** A dataset does not have the right form, or does not fit the database. */
export class DatasetError extends Error {
  override readonly name = 'DatasetError';
}

const property = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null && Object.hasOwn(value, key) ? Reflect.get(value, key) : undefined;
const isText = (value: unknown): value is string => typeof value === 'string';
const isValue = (value: unknown): value is string | null => value === null || typeof value === 'string';

function list(value: unknown, what: string): readonly unknown[] {
  if (!Array.isArray(value)) throw new DatasetError(`${what} is not a list`);
  return value;
}

function listOf<T>(value: unknown, isOne: (one: unknown) => one is T, what: string): readonly T[] {
  const all = list(value, what);
  if (!all.every(isOne)) throw new DatasetError(`${what} holds something else than text`);
  return all;
}

/** Checks a dataset that was read from a file. A message names the place, never the value. */
export function parseDataset(value: unknown): Dataset {
  const seen = new Set<string>();
  const tables = list(property(value, 'tables'), 'tables').map((item): DatasetTable => {
    const table = property(item, 'table');
    if (!isText(table)) throw new DatasetError('a table has no name');
    if (seen.has(table)) throw new DatasetError(`${table} is there twice`);
    seen.add(table);
    const columns = listOf(property(item, 'columns'), isText, `the columns of ${table}`);
    if (new Set(columns).size !== columns.length) throw new DatasetError(`${table} has a column twice`);
    const rows = list(property(item, 'rows'), `the rows of ${table}`).map((row, i) => {
      const values = listOf(row, isValue, `row ${i + 1} of ${table}`);
      if (values.length !== columns.length)
        throw new DatasetError(`row ${i + 1} of ${table} does not have one value for each column`);
      return values;
    });
    if (rows.length > 0 && columns.length === 0) throw new DatasetError(`${table} has rows without columns`);
    return { table, columns, rows };
  });
  return { tables };
}
