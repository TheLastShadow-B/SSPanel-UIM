import { expect, test } from 'vitest';
import { jsonPath } from './json-path.ts';

const text = '{"ret":1,"data":[{"id":4,"u":10,"name":"a \\"b\\", c"},{"id":5,"a b":[]}],"x":{"y":null}}';
const at = (part: string, more = 0): string => jsonPath(text, text.indexOf(part) + more);

test.each([
  ['a number', at('1,'), 'ret'],
  ['behind a number, where another could go on', at('10,', 2), 'data[0].u'],
  ['inside a text with quotes and a comma', at('b\\"'), 'data[0].name'],
  ['a name', at('u":'), 'data[0].u'],
  ['the second of a list', at('5,'), 'data[1].id'],
  ['a name with a space', at('[]'), 'data[1]["a b"]'],
  ['the comma between two objects: the list', at('},{', 1), 'data'],
  ['the end of a list', at('}],', 1), 'data'],
  ['after a list', at('null'), 'x.y'],
  ['the first character', jsonPath(text, 0), ''],
  ['after the end', jsonPath(text, text.length), ''],
])('%s', (_, path, expected) => {
  expect(path).toBe(expected);
});
