/**
 * A PHP value. JavaScript has one kind of number and moves keys like "7" to the front of an object;
 * PHP does neither, and what it prints depends on both. So:
 *
 * - `number` and `bigint` are a PHP int. A number that is not a safe integer is refused.
 * - `phpFloat(1.5)` is a PHP float, also when it has no fraction.
 * - A string is text. A `Uint8Array` is a PHP string given as its bytes, which need not be valid UTF-8.
 * - An array is a PHP array with the keys 0, 1, 2 and so on.
 * - A plain object is a PHP array with string keys. One with a key such as "7" is refused; use `phpMap`.
 * - `phpMap([[7, 'a'], ['b', 1]])` is a PHP array with any keys, in this order.
 *
 * As in PHP, an array is a list when its keys are 0 to n-1 in order, however it was built. So an
 * empty object is an empty list.
 */
export type PhpValue =
  | null
  | boolean
  | number
  | bigint
  | string
  | Uint8Array
  | PhpFloat
  | PhpMap
  | readonly PhpValue[]
  | { readonly [key: string]: PhpValue };

export type PhpKey = string | number | bigint;

/** PHP refuses to encode this value: json_encode or yaml_emit returns false. */
export class PhpEncodeError extends Error {
  override readonly name = 'PhpEncodeError';
}

export class PhpFloat {
  readonly value: number;

  constructor(value: number) {
    this.value = value;
  }
}

export const phpFloat = (value: number): PhpFloat => new PhpFloat(value);

/**
 * Refuses what has no counterpart in PHP and what the compiler may not have seen, such as a field that
 * a row does not have. Both encoders ask this for every value, so nothing is printed for it by accident.
 */
export function refuseNonValue(value: unknown): void {
  if (value === undefined) {
    throw new TypeError('undefined is not a PHP value; write null or leave the key out');
  }
  if (typeof value === 'function' || typeof value === 'symbol') {
    throw new TypeError(`a ${typeof value} is not a PHP value`);
  }
}

const intMin = -(2n ** 63n);
const intMax = 2n ** 63n - 1n;

/** The digits of a PHP int. */
export function intText(value: number | bigint): string {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new TypeError(`${value} is not a whole number that JavaScript holds exactly; use phpFloat or a bigint`);
    }
  } else if (value < intMin || value > intMax) {
    throw new TypeError('a PHP int has 64 bits; PHP itself would have made this a float');
  }
  return value.toString();
}

/**
 * Whether PHP turns this key into an int (ZEND_HANDLE_NUMERIC_STR): "7" and "-7", but not "07",
 * "+7", "-0", or a number that does not fit. PHP has no array with the string key "7", so the text
 * of a key says which kind it is.
 */
export function isIntKey(key: string): boolean {
  if (!/^(?:0|-?[1-9][0-9]{0,18})$/.test(key)) return false;
  if (key.length < 19) return true;
  const value = BigInt(key);
  return value >= intMin && value <= intMax;
}

/** A PHP array whose keys can be anything, in the order in which they were first set. */
export class PhpMap implements Iterable<readonly [string, PhpValue]> {
  readonly #items = new Map<string, PhpValue>();

  /** As in PHP, a key that is there already keeps its place, and "7" is the same key as 7. */
  set(key: PhpKey, value: PhpValue): this {
    this.#items.set(typeof key === 'string' ? key : intText(key), value);
    return this;
  }

  get(key: PhpKey): PhpValue | undefined {
    return this.#items.get(String(key));
  }

  has(key: PhpKey): boolean {
    return this.#items.has(String(key));
  }

  delete(key: PhpKey): boolean {
    return this.#items.delete(String(key));
  }

  get size(): number {
    return this.#items.size;
  }

  [Symbol.iterator](): IterableIterator<[string, PhpValue]> {
    return this.#items.entries();
  }
}

export function phpMap(entries: Iterable<readonly [PhpKey, PhpValue]> = []): PhpMap {
  const map = new PhpMap();
  for (const [key, value] of entries) map.set(key, value);
  return map;
}

/** What an encoder sees of a PHP array: the values of a list, or the keys and values of anything else. */
export type PhpArray =
  | { readonly list: readonly PhpValue[] }
  | { readonly list?: never; readonly entries: readonly (readonly [string, PhpValue])[] };

export type PhpArrayValue = PhpMap | readonly PhpValue[] | Readonly<Record<string, PhpValue>>;

const isList = (value: PhpArrayValue): value is readonly PhpValue[] => Array.isArray(value);

export function readArray(value: PhpArrayValue): PhpArray {
  if (isList(value)) return { list: value };
  if (value instanceof PhpMap) {
    const entries = [...value];
    return entries.every(([key], index) => key === String(index))
      ? { list: entries.map(([, item]) => item) }
      : { entries };
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new TypeError('an object of a class is not a PHP value; build a plain object or a phpMap from it');
  }
  const entries = Object.entries(value);
  const first = entries[0];
  if (!first) return { list: [] };
  // JavaScript puts keys like "7" first, so if there is one, it is here
  if (/^(?:0|[1-9][0-9]*)$/.test(first[0])) {
    throw new TypeError(`JavaScript does not keep the place of the key "${first[0]}" in an object; use phpMap`);
  }
  return { entries };
}

/** The values of an array that array_is_list() takes for a list, or nothing for any other value. */
export function phpArrayList(value: PhpValue): readonly PhpValue[] | undefined {
  return value instanceof PhpMap || Array.isArray(value) ? readArray(value).list : undefined;
}

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/** The characters of a PHP string. Both encoders refuse a string that is not valid UTF-8. */
export function textOf(value: string | Uint8Array): string {
  if (typeof value !== 'string') {
    try {
      return utf8.decode(value);
    } catch {
      throw new PhpEncodeError('a string is not valid UTF-8');
    }
  }
  // half of a surrogate pair has no UTF-8
  if (!value.isWellFormed()) throw new PhpEncodeError('a string is not valid UTF-8');
  return value;
}
