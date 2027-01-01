import { expect, test } from 'vitest';
import type { Change } from './changes.ts';
import { compare, readList } from './list.ts';

const change = (place: string): Change => ({
  id: '1',
  file: 'a.ts',
  line: 1,
  place,
  change: 'x → y',
  status: 'Survived',
  reason: '',
});
const list = (...places: string[]): string => places.map((place) => `a.ts\t${place}\tx → y\tit is the same\n`).join('');

test('a change that is unnoticed and not in the list is unexplained', () => {
  const both = [change('one'), change('two')];
  const { unexplained, explained, stale } = compare(both, both, readList(list('one')));
  expect(unexplained.map(({ place }) => place)).toEqual(['two']);
  expect(explained.map(({ place }) => place)).toEqual(['one']);
  expect(stale).toEqual([]);
});

test('a line of the list is stale when its change is noticed, and when there is no such change', () => {
  const { stale } = compare([change('one')], [], readList(list('one', 'gone')));
  expect(stale.map(({ line, why }) => [line.place, why])).toEqual([
    ['one', 'it is noticed now'],
    ['gone', 'there is no such change'],
  ]);
});

test('remarks and empty lines are not part of the list', () => {
  expect(readList(`# why\n\n${list('one')}`)).toHaveLength(1);
});

test.each([
  ['a line without a reason', 'a.ts\tone\tx → y\t \n', 'line 1 of the list gives no reason'],
  ['a line with a column too few', 'a.ts\tone\n', 'line 1 of the list does not have the columns'],
  ['a line that stands there twice', list('one', 'one'), 'line 2 of the list says the same'],
])('%s is refused', (_, text, message) => {
  expect(() => readList(text)).toThrow(message);
});
