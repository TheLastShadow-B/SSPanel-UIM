import type { Dataset } from '@panel/db/tools';

/** A row as the database prints it: every value is text, or null. */
export type Row = Readonly<Record<string, string | null>>;

/** What stands in a column. A column that is missing is a mistake in the check, not something to go on with. */
export function text(row: Row, column: string): string {
  const value = row[column];
  if (typeof value !== 'string') throw new Error(`the made-up data has no ${column} here`);
  return value;
}
export const number = (row: Row, column: string): number => Number(text(row, column));

/** The content of a database as rows with names, to which rows can be added. */
export class Tables {
  readonly #tables: Map<string, readonly Row[]>;

  constructor({ tables }: Dataset) {
    this.#tables = new Map(
      tables.map(({ table, columns, rows }) => [
        table,
        rows.map((row) => Object.fromEntries(columns.map((column, at) => [column, row[at] ?? null]))),
      ]),
    );
  }

  of(table: string): readonly Row[] {
    const rows = this.#tables.get(table);
    if (!rows) throw new Error(`the made-up data has no table ${table}`);
    return rows;
  }

  /** Adds rows. What one of them does not say is as in `usual`, or else as in the first row of the table. */
  add(table: string, rows: readonly Row[], usual: Row = {}): void {
    const before = this.of(table);
    const highest = Math.max(0, ...before.map((row) => Number(row['id'] ?? 0)));
    const isNumbered = before[0] !== undefined && Object.hasOwn(before[0], 'id');
    const added = rows.map((row, at) => ({
      ...before[0],
      ...(isNumbered && { id: String(highest + at + 1) }),
      ...usual,
      ...row,
    }));
    this.#tables.set(table, [...before, ...added]);
  }

  /** Another content for a table. */
  replace(table: string, rows: readonly Row[]): void {
    this.of(table);
    this.#tables.set(table, rows);
  }

  dataset(): Dataset {
    return {
      tables: [...this.#tables].map(([table, rows]) => {
        const columns = Object.keys(rows[0] ?? {});
        return { table, columns, rows: rows.map((row) => columns.map((column) => row[column] ?? null)) };
      }),
    };
  }
}
