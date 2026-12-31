import type { Tables } from '@panel/db';
import type { Dataset } from '@panel/db/tools';

export type DatasetTable = Dataset['tables'][number];
export type TableName = keyof Tables;
/** Some columns of a row, as text. */
export type Values<T extends TableName> = Partial<Record<keyof Tables[T] & string, string | null>>;
/** Every column of a row. A column that is missing does not pass the compiler. */
export type Row<T extends TableName> = Required<Values<T>>;

/** The columns come in the order of the first row. */
export function table<T extends TableName>(name: T, rows: readonly Row<T>[]): DatasetTable {
  const columns = Object.keys(rows[0] ?? {});
  return {
    table: name,
    columns,
    rows: rows.map((row) => {
      const values = new Map<string, string | null>(Object.entries(row));
      return columns.map((column) => values.get(column) ?? null);
    }),
  };
}

/** A table that is there and holds nothing. */
export const empty = (name: TableName): DatasetTable => ({ table: name, columns: [], rows: [] });
