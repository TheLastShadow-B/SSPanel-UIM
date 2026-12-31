import { expect, test } from 'vitest';
import { tableRows } from './table.ts';

const heading = '# Title\n\n| A | B |\n| --- | :-: |\n';

test('counts the rows of a table, not its heading', () => {
  expect(tableRows(heading)).toBe(0);
  expect(tableRows(`${heading}| 1 | 2 |\n| 3 | 4 |\n\ntext | with a bar\n`)).toBe(2);
});

test('a file without a table is an error, not zero', () => {
  expect(() => tableRows('nothing here')).toThrow('no table');
});
