import { describe, expect, it } from 'vitest';
import { isObject, isText, isWhole, orNull, readData } from './read.ts';

const readPerson = readData(isObject<{ name: string; age: number | null }>({ name: isText, age: orNull(isWhole) }));

describe('reading an answer', () => {
  it('takes what was promised, and more', () => {
    expect(readPerson({ data: { name: 'a', age: null, more: true } })).toEqual({ name: 'a', age: null, more: true });
  });

  it.each([undefined, null, [], {}, { data: null }, { data: { name: 'a' } }, { data: { name: 'a', age: '7' } }])(
    'refuses %j',
    (body) => {
      expect(() => readPerson(body)).toThrow(TypeError);
    },
  );
});
