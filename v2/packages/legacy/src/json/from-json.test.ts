import { describe, expect, test } from 'vitest';
import { PhpMap } from '../value/value.ts';
import { decodePhpJson, fromPhpJson, PhpDecodeError } from './from-json.ts';
import { toPhpJson } from './json.ts';

/** What json_encode() makes of what json_decode() made of it. */
const again = (json: string): string => toPhpJson(fromPhpJson(json));

// PHP 8.4.29 gave these answers: json_encode(json_decode($json, true))
describe('read and written again, as PHP does', () => {
  test.each([
    // ints and floats
    ['[1,1.0,1e2,-0,-0.0,-0e0]', '[1,1,100,0,-0,-0]'],
    ['[9007199254740993,-9007199254740993]', '[9007199254740993,-9007199254740993]'],
    ['[9223372036854775807,-9223372036854775808]', '[9223372036854775807,-9223372036854775808]'],
    ['[9223372036854775808,-9223372036854775809]', '[9.223372036854776e+18,-9.223372036854776e+18]'],
    ['[100000000000000000000,0.30000000000000004,1e-999]', '[1.0e+20,0.30000000000000004,0]'],
    // keys
    ['{"b":1,"10":2,"a":3,"9":4}', '{"b":1,"10":2,"a":3,"9":4}'],
    ['{"0":"a","1":"b","c":"d"}', '{"0":"a","1":"b","c":"d"}'],
    ['{"0":"a","1":"b"}', '["a","b"]'],
    ['{"1":"a","0":"b"}', '{"1":"a","0":"b"}'],
    ['{"a":1,"b":2,"a":3}', '{"a":3,"b":2}'],
    ['{"":1,"__proto__":2,"07":3,"-0":4}', '{"":1,"__proto__":2,"07":3,"-0":4}'],
    ['{"a":{},"b":[]}', '{"a":[],"b":[]}'],
    // text
    [String.raw`"a/b\/\u4e2d\ud83d\uDE00\u0000\""`, String.raw`"a\/b\/\u4e2d\ud83d\ude00\u0000\""`],
    [String.raw`"中\b\f\n\r\t\\"`, String.raw`"\u4e2d\b\f\n\r\t\\"`],
    [' \t\r\n{ "a" : [ 1 , 2 ] }\n', '{"a":[1,2]}'],
    ['[true,false,null]', '[true,false,null]'],
  ])('%s', (json, expected) => {
    expect(again(json)).toBe(expected);
  });
});

// and for these json_decode() returned null
test.each([
  '',
  ' ',
  'null',
  'TRUE',
  'Null',
  '{"a":1,}',
  '[1,]',
  '[,1]',
  '[1 2]',
  '[1]]',
  '[1}',
  '{"a"}',
  '{a:1}',
  "{'a':1}",
  '{1:2}',
  '01',
  '1.',
  '.5',
  '+1',
  '-',
  '1e',
  'NaN',
  '"a',
  '"\t"',
  '"\0"',
  '{}\0',
  '\u{FEFF}{}',
  '\u{A0}{}',
  '// a comment',
  String.raw`"\x"`,
  String.raw`"\u12"`,
  String.raw`"\ud83d"`,
  String.raw`"\ude00\ud83d"`,
  ',}',
])('no JSON: %j', (json) => {
  expect(fromPhpJson(json)).toBeNull();
  expect(fromPhpJson(Buffer.from(json))).toBeNull();
});

test('bytes that are no UTF-8, and half of a surrogate pair, are no JSON', () => {
  expect(fromPhpJson(new Uint8Array([0x22, 0xff, 0x22]))).toBeNull();
  expect(fromPhpJson(new Uint8Array([0x22, 0xc3, 0xa4, 0x22]))).toBe('ä');
  expect(fromPhpJson('"\uD83D"')).toBeNull();
  expect(fromPhpJson('1\uD83D')).toBeNull();
});

test('what is no text at all is a mistake of the caller, and not a text that is no JSON', () => {
  // @ts-expect-error the compiler refuses it too
  expect(() => fromPhpJson(5)).toThrow(TypeError);
});

test('511 levels are read, and one more is not', () => {
  const lists = (levels: number): string => '['.repeat(levels) + ']'.repeat(levels);
  const maps = (levels: number): string => `${'{"a":'.repeat(levels)}1${'}'.repeat(levels)}`;
  for (const nested of [lists, maps]) {
    expect(again(nested(511))).toBe(nested(511));
    expect(fromPhpJson(nested(512))).toBeNull();
  }
});

test('the kinds stay apart: a map is not a list, and an int is a number or a bigint', () => {
  expect(fromPhpJson('{}')).toBeInstanceOf(PhpMap);
  expect(fromPhpJson('[]')).toEqual([]);
  expect(fromPhpJson('9007199254740991')).toBe(9_007_199_254_740_991);
  expect(fromPhpJson('9007199254740992')).toBe(9_007_199_254_740_992n);
  // an int has no zero with a sign
  expect(fromPhpJson('-0')).toBe(0);
});

test('as objects, a name that begins with a NUL spoils the whole text', () => {
  const json = String.raw`[{"\u0000a":1}]`;
  expect(again(json)).toBe(json);
  expect(fromPhpJson(json, { objects: true })).toBeNull();
  expect(() => decodePhpJson(json, { objects: true })).toThrow('The decoded property name is invalid');
  expect(toPhpJson(fromPhpJson('{"a":1}', { objects: true }))).toBe('{"a":1}');
  expect(fromPhpJson(String.raw`"\u0000a"`, { objects: true })).toBe('\0a');
});

test('a report of 50,000 rows is read', () => {
  const rows = Array.from({ length: 50_000 }, (_, id) => ({ user_id: id, u: 2 ** 40 + id, d: 7, name: 'a\\"b' }));
  const read = fromPhpJson(JSON.stringify({ data: rows }));
  const data = read instanceof PhpMap ? read.get('data') : undefined;
  expect(data).toHaveLength(50_000);
});

// json_last_error_msg() of PHP 8.4.29 after json_decode($json, true, 3)
describe('what is wrong with a text', () => {
  const syntax = 'Syntax error';
  const bracket = 'State mismatch (invalid or malformed JSON)';
  const control = 'Control character error, possibly incorrectly encoded';
  const surrogate = 'Single unpaired UTF-16 surrogate in unicode escape';
  const bytes = 'Malformed UTF-8 characters, possibly incorrectly encoded';
  const depth = 'Maximum stack depth exceeded';
  const messageFor = (json: string | Uint8Array): string => {
    try {
      decodePhpJson(json, { depth: 3 });
      return 'nothing';
    } catch (error) {
      if (error instanceof PhpDecodeError) return error.message;
      throw error;
    }
  };

  test.each([
    ['', syntax],
    [' ', syntax],
    ['{', syntax],
    ['[', syntax],
    ['[1,]', syntax],
    ['1 2', syntax],
    ['[1 2]', syntax],
    ['{"a" 1}', syntax],
    ['nul', syntax],
    [String.raw`"\x"`, syntax],
    [String.raw`"\u12"`, syntax],
    ['[1}', bracket],
    ['{"a":1]', bracket],
    ['[}', bracket],
    ['{]', bracket],
    ['"a', control],
    [' "a', control],
    // a string without an end, after everything that can stand in one
    [String.raw`"\nab`, control],
    [String.raw`"\u00e4x`, control],
    [String.raw`"\ud7ffx`, control],
    [String.raw`"\ud83d\ude00x`, control],
    // the first thing that is wrong counts, and here that is not the end
    [String.raw`"\u00eg`, syntax],
    [String.raw`"\ud800x`, surrogate],
    [String.raw`"\ud83d\ude0g`, surrogate],
    ['\u0001', control],
    ['"a\n"', control],
    ['1\0', control],
    [String.raw`"\ud800"`, surrogate],
    [String.raw`"\udc00"`, surrogate],
    [String.raw`"\ud800\u0041"`, surrogate],
    ['[[[1]]]', depth],
    ['{"a":[{}]}', depth],
    ['[[1]]', 'nothing'],
  ])('%j: %s', (json, message) => {
    expect(messageFor(json)).toBe(message);
    expect(messageFor(Buffer.from(json))).toBe(message);
  });

  test('the error has its own name', () => {
    expect(() => decodePhpJson('')).toThrow(expect.objectContaining({ name: 'PhpDecodeError' }));
  });

  test('bytes that are no UTF-8, wherever they are, but not before something else is wrong', () => {
    const placeholder = '\uFFFD';
    for (const before of ['', '["', '"ab', `["${placeholder}","`]) {
      for (const bad of [[0xff], [0xc3], [0xed, 0xa0, 0x80], [0xef, 0xbf, 0x41]]) {
        expect(messageFor(Buffer.concat([Buffer.from(before), Buffer.from(bad), Buffer.from('"]')]))).toBe(bytes);
      }
    }
    for (const before of ['[1}', `["${placeholder}${placeholder}ä"}`]) {
      expect(messageFor(Buffer.concat([Buffer.from(before), Buffer.from([0xff])]))).toBe(bracket);
    }
    expect(messageFor('"\uD83D"')).toBe(bytes);
    // a byte order mark is a character that JSON does not have
    expect(messageFor(new Uint8Array([0xef, 0xbb, 0xbf, 0xff]))).toBe(syntax);
    expect(messageFor(`["${placeholder}"]`)).toBe('nothing');
    expect(messageFor(Buffer.from(`["${placeholder}"]`))).toBe('nothing');
  });
});
