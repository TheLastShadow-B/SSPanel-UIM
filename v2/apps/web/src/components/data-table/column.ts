import type { ReactNode } from 'react';

/** One column of a list. It also says what becomes of it on a phone, where a list is not a table. */
export interface Column<Row extends object> {
  readonly id: string;
  readonly header: string;
  /** What is sorted, searched and shown. Null is shown as a dash and always sorted last. */
  readonly value: (row: Row) => string | number | null;
  /** How the value looks, when it is more than its text. */
  readonly cell?: (row: Row) => ReactNode;
  readonly sortable?: boolean;
  /** Numbers stand at the right and line up. */
  readonly numeric?: boolean;
  /** In rem. Columns without a width share the rest; the first one, which is the name, has none. */
  readonly width?: number;
  /**
   * In which order the columns go when there is not enough room for the name: 1 is the least important. Those with the
   * same number go together, and one without a number always stays. See `columns-in.ts`.
   */
  readonly givesWay?: number;
  /**
   * On a phone a row has three places: "title" at the left, then "state", then one "detail" at the right. Leave it out
   * for columns that only matter on a wide screen; the item itself shows them.
   */
  readonly phone?: 'title' | 'state' | 'detail';
  /** How the value reads on a phone, where no header explains it: "18 people". */
  readonly phoneText?: (row: Row) => string | null;
}

/** A filter above the list. A row is shown when one of its values is among those chosen; nothing chosen shows all. */
export interface Filter<Row extends object> {
  readonly id: string;
  readonly label: string;
  readonly value: (row: Row) => string | readonly string[];
  readonly options: readonly { readonly value: string; readonly label: string }[];
  /** Values that an address may have although no option is there for them. Without it, only those of the options. */
  readonly accepts?: (value: string) => boolean;
}
