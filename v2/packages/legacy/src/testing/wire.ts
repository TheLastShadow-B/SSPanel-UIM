import { createHash } from 'node:crypto';
import { isIntKey, PhpFloat, phpFloat, PhpMap, phpMap, type PhpValue } from '../value/value.ts';

/**
 * How a PHP value travels between PHP and this code, and how it is kept in a file: as JSON, where
 * null, true, false, a text and a list stand for themselves, and everything that JSON would blur is
 * spelt out. Ints are decimal digits, floats their 64 bits and broken strings their bytes, both in hex.
 */
export type Wire =
  | null
  | boolean
  | string
  | readonly Wire[]
  | { readonly i: string }
  | { readonly f: string }
  | { readonly b: string }
  | { readonly m: readonly (readonly [WireKey, Wire])[] };
export type WireKey = string | { readonly i: string };

const isList = (wire: Wire): wire is readonly Wire[] => Array.isArray(wire);

/**
 * The value, built the way the panel's code would build it: with plain objects and numbers where
 * they can hold it, and with phpMap and bigint where they cannot.
 */
export function fromWire(wire: Wire): PhpValue {
  if (wire === null || typeof wire !== 'object') return wire;
  if (isList(wire)) return wire.map(fromWire);
  if ('i' in wire) return intFrom(wire.i);
  if ('f' in wire) return phpFloat(Buffer.from(wire.f, 'hex').readDoubleBE());
  if ('b' in wire) return new Uint8Array(Buffer.from(wire.b, 'hex'));
  const plain = wire.m.every(([key]) => typeof key === 'string' && !/^[0-9]|^__proto__$/.test(key));
  if (plain)
    return Object.fromEntries(wire.m.map(([key, value]) => [typeof key === 'string' ? key : key.i, fromWire(value)]));
  return mapFrom(wire.m);
}

const intFrom = (digits: string): number | bigint =>
  Number.isSafeInteger(Number(digits)) ? Number(digits) : BigInt(digits);

const mapFrom = (entries: readonly (readonly [WireKey, Wire])[]): PhpMap =>
  phpMap(entries.map(([key, value]) => [typeof key === 'string' ? key : intFrom(key.i), fromWire(value)] as const));

/**
 * Describes a value from what is in memory, not from what was sent. answer.php does the same with
 * the value that PHP has. Equal descriptions mean that both sides encode the same value.
 */
export function describe(value: PhpValue): string {
  if (value === null) return 'n';
  if (value === true) return 't';
  if (value === false) return 'f';
  if (typeof value === 'number' || typeof value === 'bigint') return `i${BigInt(value)}`;
  if (typeof value === 'string' || value instanceof Uint8Array) return `s${Buffer.from(value).toString('hex')}`;
  if (value instanceof PhpFloat) {
    const bits = Buffer.alloc(8);
    bits.writeDoubleBE(value.value);
    return `d${bits.toString('hex')}`;
  }
  const entries = value instanceof PhpMap ? [...value] : Object.entries<PhpValue>(value);
  const items = entries.map(([key, item]) => `${isIntKey(key) ? `i${key}` : describe(key)}=${describe(item)},`);
  return `a${entries.length}(${items.join('')})`;
}

export const fingerprint = (value: PhpValue): string => createHash('md5').update(describe(value)).digest('hex');
