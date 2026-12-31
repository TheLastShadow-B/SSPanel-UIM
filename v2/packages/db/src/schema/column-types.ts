import type { ColumnType } from 'kysely';

/** A 64-bit integer. It arrives as text, because a JavaScript number cannot hold all of them. */
export type Int64 = ColumnType<string, string | bigint, string | bigint>;

/** An exact decimal number, as text such as "12.30". For money, see `Money` in packages/core. */
export type Decimal = string;

/** Text as MariaDB prints it: 2026-01-31, in the time zone of whoever wrote it. */
export type DateText = string;

/** Text as MariaDB prints it: 2026-01-31 23:59:59, in the time zone of whoever wrote it. */
export type DateTimeText = string;

/** A column that may be left out of a new row, because the database has a value for it. */
export type HasDefault<T> =
  T extends ColumnType<infer S, infer I, infer U> ? ColumnType<S, I | undefined, U> : ColumnType<T, T | undefined, T>;

/** A column that can be null, and is when it is left out. */
export type Nullable<T> =
  T extends ColumnType<infer S, infer I, infer U>
    ? ColumnType<S | null, I | null | undefined, U | null>
    : ColumnType<T | null, T | null | undefined, T | null>;
