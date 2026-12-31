import { floatText } from '../float/float.ts';
import {
  intText,
  isIntKey,
  PhpFloat,
  PhpMap,
  phpMap,
  readArray,
  type PhpArrayValue,
  type PhpKey,
  type PhpValue,
} from '../value/value.ts';

// How PHP reads a value that is not of the type it wants. The settings of a node are written by hand, so a port comes
// as a text, a switch as a number and a name as a list, and the old panel makes something out of each of them.

/** is_array(): a list, a map or a plain object. */
export const isPhpArray = (value: PhpValue): value is PhpArrayValue =>
  typeof value === 'object' && value !== null && !(value instanceof PhpFloat) && !(value instanceof Uint8Array);

/** A copy as a map. The copy can be changed, what it is a copy of stays as it is. */
export function phpMapOf(array: PhpArrayValue): PhpMap {
  const read = readArray(array);
  return phpMap(read.list ? read.list.map((value, index) => [index, value] as const) : read.entries);
}

/** The values of an array, without their keys. */
export function phpValues(array: PhpArrayValue): readonly PhpValue[] {
  const read = readArray(array);
  return read.list ?? read.entries.map(([, value]) => value);
}

const isText = (value: PhpValue): value is string | Uint8Array =>
  typeof value === 'string' || value instanceof Uint8Array;

/** One byte of a text, which is a text again. Half of a character is none, and no encoder takes it. */
function byteAt(text: string | Uint8Array, index: number): PhpValue {
  const byte = Buffer.from(text).at(index);
  if (byte === undefined) return null;
  return byte < 0x80 ? String.fromCharCode(byte) : Uint8Array.of(byte);
}

function step(value: PhpValue, key: string | number): PhpValue {
  if (isPhpArray(value)) {
    if (value instanceof PhpMap) return value.get(key) ?? null;
    const read = readArray(value);
    if (read.list) return read.list.find((_, index) => String(index) === String(key)) ?? null;
    return read.entries.find(([name]) => name === String(key))?.[1] ?? null;
  }
  return isText(value) && isIntKey(String(key)) ? byteAt(value, Number(key)) : null;
}

/**
 * `$value['a'][0] ?? null`: what stands at this place, or null when one step of the way there is missing. A number
 * takes one byte out of a text, so `'www.example.com'[0]` is `w` where a list of names was expected.
 */
export function phpAt(value: PhpValue, ...path: readonly (string | number)[]): PhpValue {
  let found = value;
  for (const key of path) found = step(found, key);
  return found;
}

// `(…$)?` would not do for the end: an optional group that takes nothing counts as one that was not there.
const space = '[ \\t\\n\\r\\v\\f]*';
const numeric = new RegExp(`^${space}([+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?)(?:(${space}$)|)`);

/** `$a ?? $b ?? $c`: the first one that is not null. */
export const phpFirst = (...values: readonly PhpValue[]): PhpValue => values.find((value) => value !== null) ?? null;

/** The number that a text begins with, and whether the text is a number as a whole (`is_numeric`). */
function numberIn(text: string): { readonly digits: string; readonly whole: boolean } | undefined {
  const [, digits, end] = numeric.exec(text) ?? [];
  return digits === undefined ? undefined : { digits, whole: end !== undefined };
}

const largest = 2n ** 63n - 1n;
const smallest = -(2n ** 63n);
const asInt = (value: bigint): number | bigint => (Number.isSafeInteger(Number(value)) ? Number(value) : value);

/** What is too large for an int ends at the largest one when it was a text, and is cut to 64 bits when it was a float. */
const textToInt = (digits: string): bigint => {
  if (/^[+-]?\d+$/.test(digits)) {
    const value = BigInt(digits);
    return value > largest ? largest : value < smallest ? smallest : value;
  }
  const value = Number(digits);
  if (value >= Number(largest)) return largest;
  return value < Number(smallest) ? smallest : BigInt(Math.trunc(value));
};

const textOf = (value: string | Uint8Array): string =>
  typeof value === 'string' ? value : Buffer.from(value).toString('latin1');

/** `(int) $value`. */
export function phpInt(value: PhpValue): number | bigint {
  if (value === null) return 0;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'number' || typeof value === 'bigint') return value;
  if (value instanceof PhpFloat) {
    return Number.isFinite(value.value) ? asInt(BigInt.asIntN(64, BigInt(Math.trunc(value.value)))) : 0;
  }
  if (isText(value)) {
    const found = numberIn(textOf(value));
    return found ? asInt(textToInt(found.digits)) : 0;
  }
  return phpBool(value) ? 1 : 0;
}

/** `(bool) $value`. The text `0` is false, and every other text that is not empty is true, `false` as well. */
export function phpBool(value: PhpValue): boolean {
  if (value === null) return false;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number' || typeof value === 'bigint') return value !== 0 && value !== 0n;
  if (value instanceof PhpFloat) return value.value !== 0;
  if (isText(value)) return value.length > 0 && textOf(value) !== '0';
  return phpValues(value).length > 0;
}

/** `(string) $value`. An array is the word `Array`. */
export function phpText(value: PhpValue): string | Uint8Array {
  if (value === null || value === false) return '';
  if (value === true) return '1';
  if (typeof value === 'number' || typeof value === 'bigint') return intText(value);
  if (value instanceof PhpFloat) return floatText(value.value, 'E', 14);
  return isText(value) ? value : 'Array';
}

/** `$value > 0`. A text that is no number is compared with the text `0`, and an array is larger than any number. */
export function phpIsPositive(value: PhpValue): boolean {
  if (value === null || typeof value === 'boolean') return value === true;
  if (typeof value === 'number' || typeof value === 'bigint') return value > 0;
  if (value instanceof PhpFloat) return value.value > 0;
  if (!isText(value)) return true;
  const found = numberIn(textOf(value));
  return found?.whole === true ? Number(found.digits) > 0 : textOf(value) > '0';
}

/** trim(). */
export const phpTrim = (text: string): string => text.replace(/^[ \t\n\r\0\v]+/, '').replace(/[ \t\n\r\0\v]+$/, '');

/** array_merge(): a name that is there already keeps its place and gets the later value; numbers count on from 0. */
export function phpMerge(...arrays: readonly PhpArrayValue[]): PhpMap {
  const merged = new PhpMap();
  let next = 0;
  for (const array of arrays) {
    for (const [key, value] of phpMapOf(array)) merged.set(isIntKey(key) ? next++ : key, value);
  }
  return merged;
}

/** `$array[] = $value`, for each of the values. The first number after the largest that is there comes next. */
export function phpAppend(array: PhpArrayValue, values: readonly PhpValue[]): PhpArrayValue {
  const read = readArray(array);
  if (read.list) return [...read.list, ...values];
  const map = phpMap(read.entries);
  const numbers = read.entries.flatMap(([key]) => (isIntKey(key) ? [BigInt(key)] : []));
  let next: PhpKey = numbers.reduce((most, key) => (key >= most ? key + 1n : most), numbers[0] ?? 0n);
  for (const value of values) map.set(next++, value);
  return map;
}
