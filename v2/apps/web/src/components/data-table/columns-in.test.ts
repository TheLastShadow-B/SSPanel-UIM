import { describe, expect, it } from 'vitest';
import type { Column } from './column.ts';
import { columnsIn } from './columns-in.ts';

const column = (id: string, width?: number, givesWay?: number): Column<object> => ({
  id,
  header: id,
  value: () => id,
  ...(width !== undefined && { width }),
  ...(givesWay !== undefined && { givesWay }),
});
const columns = [
  column('name'),
  column('state', 8),
  column('a', 5, 2),
  column('b', 5, 2),
  column('users', 5),
  column('limit', 7, 1),
];
const shown = (width: number): string =>
  columnsIn(columns, width)
    .map(({ id }) => id)
    .join(' ');
/** What the others leave for the name. */
const left = (width: number): number => columnsIn(columns, width).reduce((rest, one) => rest - (one.width ?? 0), width);

describe('the columns of a table', () => {
  it('are all there when the name keeps its room', () => {
    expect(shown(51.5)).toBe('name state a b users limit');
  });

  it('go one after the other, the least important first, and those that matter as much together', () => {
    expect(shown(51.4)).toBe('name state a b users');
    expect(shown(44.5)).toBe('name state a b users');
    expect(shown(44.4)).toBe('name state users');
  });

  it('stay when they are what matters, however narrow the table is', () => {
    expect(shown(10)).toBe('name state users');
  });

  it('leave the name its room in every table that is wide enough for what has to stay', () => {
    for (let width = 34.5; width < 130; width += 0.25) expect(left(width), `${width} rem`).toBeGreaterThanOrEqual(21.5);
  });

  it('share the rest when more than one has no width', () => {
    const two = [column('name'), column('about', undefined, 1), column('state', 8)];
    expect(columnsIn(two, 51).length).toBe(3);
    expect(columnsIn(two, 50.9).map(({ id }) => id)).toEqual(['name', 'state']);
  });
});
