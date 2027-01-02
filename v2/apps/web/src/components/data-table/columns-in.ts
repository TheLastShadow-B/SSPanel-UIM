import type { Column } from './column.ts';

/** In rem: 320 pixels for the letters of a name, and the room at both sides of them. */
const nameNeeds = 21.5;

/**
 * The columns that a table of this width has room for, in rem. The name gets what the others leave. While that is too
 * little to tell one name from another, the least important column goes, together with those that matter as much. So the
 * name never has less room in a wider table than it needs.
 */
export function columnsIn<Row extends object>(columns: readonly Column<Row>[], width: number): readonly Column<Row>[] {
  const taken = columns.reduce((sum, column) => sum + (column.width ?? 0), 0);
  const sharing = columns.filter((column) => column.width === undefined).length;
  if (width - taken >= sharing * nameNeeds) return columns;
  const first = Math.min(...columns.map(({ givesWay = Infinity }) => givesWay));
  return first === Infinity
    ? columns
    : columnsIn(
        columns.filter(({ givesWay }) => givesWay !== first),
        width,
      );
}
