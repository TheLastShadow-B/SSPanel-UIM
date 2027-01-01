import { expect, test } from 'vitest';
import { fromPhpJson } from '../json/from-json.ts';
import { toPhpJson } from '../json/json.ts';
import { phpFloat, type PhpValue } from '../value/value.ts';
import {
  isPhpArray,
  phpAppend,
  phpAt,
  phpBool,
  phpFirst,
  phpInt,
  phpIsPositive,
  phpMapOf,
  phpMerge,
  phpText,
  phpTrim,
  phpValues,
} from './loose.ts';

// Each line is what PHP 8.4.29 printed for the value: (int), (bool), (string) and > 0.
const converted: readonly (readonly [json: string, int: string, bool: boolean, text: string, positive: boolean])[] = [
  ['null', '0', false, '', false],
  ['true', '1', true, '1', true],
  ['false', '0', false, '', false],
  ['0', '0', false, '0', false],
  ['-1', '-1', true, '-1', false],
  ['9223372036854775807', '9223372036854775807', true, '9223372036854775807', true],
  ['0.5', '0', true, '0.5', true],
  ['-0.0', '0', false, '-0', false],
  ['99.9', '99', true, '99.9', true],
  ['-1.9', '-1', true, '-1.9', false],
  ['1e20', '7766279631452241920', true, '1.0E+20', true],
  ['1e999', '0', true, 'INF', true],
  ['0.30000000000000004', '0', true, '0.3', true],
  ['123456789012345680.0', '123456789012345680', true, '1.2345678901235E+17', true],
  ['12345678901222.5', '12345678901222', true, '12345678901222', true],
  ['0.00001', '0', true, '1.0E-5', true],
  ['""', '0', false, '', false],
  ['"0"', '0', false, '0', false],
  ['"0.0"', '0', true, '0.0', false],
  ['"00"', '0', true, '00', false],
  ['" 100"', '100', true, ' 100', true],
  ['"100 "', '100', true, '100 ', true],
  ['"0 Mbps"', '0', true, '0 Mbps', true],
  ['"100 Mbps"', '100', true, '100 Mbps', true],
  ['"-5 Mbps"', '-5', true, '-5 Mbps', false],
  ['"fast"', '0', true, 'fast', true],
  ['"1e3"', '1000', true, '1e3', true],
  ['"+7"', '7', true, '+7', true],
  ['".5"', '0', true, '.5', true],
  ['"1e20"', '9223372036854775807', true, '1e20', true],
  ['"1e999"', '0', true, '1e999', true],
  ['"-1e999 Mbps"', '0', true, '-1e999 Mbps', false],
  ['"-99999999999999999999"', '-9223372036854775808', true, '-99999999999999999999', false],
  ['[]', '0', false, 'Array', true],
  ['{}', '0', false, 'Array', true],
  ['[0]', '1', true, 'Array', true],
  ['{"a":1}', '1', true, 'Array', true],
];

test.each(converted)('%s is converted as PHP does', (json, int, bool, text, positive) => {
  const value = fromPhpJson(json);
  expect([String(phpInt(value)), phpBool(value), phpText(value), phpIsPositive(value)]).toEqual([
    int,
    bool,
    text,
    positive,
  ]);
});

test('an int that is a bigint is read like any other', () => {
  expect([0n, 2n ** 60n, -(2n ** 60n)].map((int) => [phpBool(int), phpIsPositive(int)])).toEqual([
    [false, false],
    [true, true],
    [true, false],
  ]);
});

test('a text with more digits than a float can hold is 0, like one that is infinite', () => {
  expect([308, 309].map((digits) => String(phpInt('9'.repeat(digits))))).toEqual(['9223372036854775807', '0']);
});

const settings = fromPhpJson(
  '{"host":"www.example.com","header":{"Host":["a","b"]},"none":null,"port":443,"map":{"0":"x","2":"y"},"wide":"香"}',
);

test('what stands at a place is found, and a step that is missing gives null', () => {
  expect(phpAt(settings, 'header', 'Host', 1)).toBe('b');
  expect(phpAt(settings, 'map', 0)).toBe('x');
  for (const path of [
    ['none'],
    ['none', 'a'],
    ['header', 'Host', 2],
    ['header', 'Host', 'a'],
    ['port', 0],
    ['port', 'a'],
    ['host', 'a'],
    ['host', 'a', 'b'],
    ['host', 99],
    ['map', 1],
    ['nothing', 'a', 0],
  ]) {
    expect([path, phpAt(settings, ...path)]).toEqual([path, null]);
  }
  expect(phpAt({ a: { b: [1, 2] } }, 'a', 'b', 1)).toBe(2);
  expect(phpAt({ a: 1 }, 'toString')).toBeNull();
});

test('the first value that is there counts, also when it is empty', () => {
  expect(phpFirst(null, '', 'a')).toBe('');
  expect(phpFirst(null, false)).toBe(false);
  expect(phpFirst(null, null)).toBeNull();
});

test('a number takes one byte out of a text', () => {
  expect(phpAt(settings, 'host', 0)).toBe('w');
  expect(phpAt(settings, 'host', 0, 0)).toBe('w');
  expect(phpAt('', 0)).toBeNull();
  // half of a character is a text that no encoder takes
  expect(phpAt(settings, 'wide', 0)).toEqual(Uint8Array.of(0xe9));
  expect(phpAt('À', 1)).toEqual(Uint8Array.of(0x80));
});

test('arrays are told from everything else, and are read without their keys', () => {
  for (const array of [[], {}, [1], fromPhpJson('{}')]) expect(isPhpArray(array)).toBe(true);
  for (const other of [null, 'text', 5, phpFloat(1), Uint8Array.of(65)]) expect(isPhpArray(other)).toBe(false);
  expect(phpValues({ a: 1, b: 2 })).toEqual([1, 2]);
  expect(phpValues([3])).toEqual([3]);
});

test('spaces are taken off both ends, and only those of PHP', () => {
  expect(phpTrim(' \t\n\r\0\v a b \v')).toBe('a b');
  expect(phpTrim('a b')).toBe('a b');
  expect(phpTrim('\u00a0a\f')).toBe('\u00a0a\f');
});

const read = (json: string): readonly PhpValue[] => {
  const value = fromPhpJson(json);
  if (!isPhpArray(value)) throw new TypeError(json);
  return phpValues(value);
};

// What PHP 8.4.29 printed for array_merge() of the arrays on the left
test.each([
  ['[{"a":1,"b":2},{"b":3,"c":4}]', '{"a":1,"b":3,"c":4}'],
  ['[{"5":"a","x":1},{"5":"b","9":"c"}]', '{"0":"a","x":1,"1":"b","2":"c"}'],
  ['[[],[]]', '[]'],
  ['[[1],[2]]', '[1,2]'],
])('%s is merged as PHP does', (arrays, merged) => {
  expect(toPhpJson(phpMerge(...read(arrays).filter(isPhpArray)))).toBe(merged);
});

test('values are added with the next number, and nothing that was handed in changes', () => {
  const [list, map, below] = read('[["a"],{"x":1,"7":2,"3":3},{"-5":1}]').filter(isPhpArray);
  if (!list || !map || !below) throw new TypeError();
  expect(toPhpJson(phpAppend(list, ['b', 'c']))).toBe('["a","b","c"]');
  expect(toPhpJson(phpAppend(map, ['b', 'c']))).toBe('{"x":1,"7":2,"3":3,"8":"b","9":"c"}');
  expect(toPhpJson(phpAppend(below, ['b']))).toBe('{"-5":1,"-4":"b"}');
  phpMapOf(map).set('x', 9);
  expect([toPhpJson(list), toPhpJson(map)]).toEqual(['["a"]', '{"x":1,"7":2,"3":3}']);
});
