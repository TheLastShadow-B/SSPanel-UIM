import { expect, test } from 'vitest';
import { compareLines } from './lines.ts';

const types = (type: string): string =>
  `export interface A {\n  id: ${type};\n}\nexport interface B {\n  id: string;\n}\n`;

test('a line that differs is shown with its table, both as it is and as it would be', () => {
  expect(compareLines(types('string'), types('string'))).toEqual([]);
  expect(compareLines(types('number'), types('string'))).toEqual(['- A id: number;', '+ A id: string;']);
});

test('another order is a difference too', () => {
  expect(compareLines('a\nb\n', 'b\na\n')).toHaveLength(1);
});
