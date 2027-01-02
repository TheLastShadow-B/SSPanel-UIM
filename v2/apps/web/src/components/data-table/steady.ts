import { useState } from 'react';
import { sameList, type ListState } from './address.ts';

/** A row of a list as it is shown: which one it is, and what it says. */
export interface Entry<Row extends object> {
  readonly id: string;
  readonly item: Row;
}

interface Given<Row extends object> {
  /** The rows that belong into the list now, in their right order. */
  readonly fresh: readonly Entry<Row>[];
  /** Everything that there is, also what the filters leave out. */
  readonly data: readonly Row[];
  /** When these values came. Another time means that there are new ones, also when they say the same as before. */
  readonly at: number;
  readonly idOf: (row: Row) => string;
  /** What the person has chosen: the search, the order and the filters. */
  readonly choice: ListState;
  /** Somebody is at the list, so nothing in it may move. */
  readonly isHeld: boolean;
  /** What is shown for a row that is gone while the list is held. Without it, the row goes at once. */
  readonly gone?: ((row: Row) => Row) | undefined;
}

/**
 * The rows with their new values, at the places that they had. One that no longer belongs here stays, and so does one
 * that is gone: what comes after it would move up under the pointer. New ones come at the end.
 */
export function inPlace<Row extends object>(
  before: readonly Entry<Row>[],
  { fresh, data, idOf, gone }: Pick<Given<Row>, 'fresh' | 'data' | 'idOf' | 'gone'>,
): readonly Entry<Row>[] {
  const all = new Map(data.map((row) => [idOf(row), row]));
  const had = new Set(before.map(({ id }) => id));
  return [
    ...before.flatMap(({ id, item }) => {
      const now = all.get(id);
      if (now !== undefined) return [{ id, item: now }];
      return gone ? [{ id, item: gone(item) }] : [];
    }),
    ...fresh.filter(({ id }) => !had.has(id)),
  ];
}

const sameRows = <Row extends object>(a: readonly Entry<Row>[], b: readonly Entry<Row>[]): boolean =>
  a === b || (a.length === b.length && a.every(({ id, item }, place) => b[place]?.id === id && b[place].item === item));

interface Kept<Row extends object> {
  readonly fresh: readonly Entry<Row>[];
  readonly at: number;
  readonly choice: ListState;
  /** The visit that has had its first new values: the next ones of the same visit move nothing. */
  readonly visit: number | null;
  readonly rows: readonly Entry<Row>[];
}

/**
 * Keeps the order of a list while somebody is at it. New values appear where the row stands. The list is put into its
 * right order again when the person chooses something else, with the first new values that come right after they came
 * back to the page, and with the first ones that come while nobody is there. That nobody is there any more is no reason
 * by itself: a list that is left would move in that very moment.
 */
export function useSteadyRows<Row extends object>(
  given: Given<Row> & {
    /** Which visit to the page has just begun. Null: it is not new any more, and its person may be at work here. */
    readonly visit: number | null;
  },
): readonly Entry<Row>[] {
  const { fresh, data, at, idOf, choice, isHeld, visit, gone } = given;
  const [kept, setKept] = useState<Kept<Row>>({ fresh, at, choice, visit: null, rows: fresh });
  const isChosen = !sameList(kept.choice, choice);
  if (kept.at === at && sameRows(kept.fresh, fresh) && !isChosen) return kept.rows;
  const isNew = kept.at !== at;
  const mayMove = isChosen || (isNew && (!isHeld || (visit !== null && kept.visit !== visit)));
  const rows = mayMove ? fresh : inPlace(kept.rows, { fresh, data, idOf, gone });
  setKept({ fresh, at, choice, visit: isNew ? visit : kept.visit, rows });
  return rows;
}
