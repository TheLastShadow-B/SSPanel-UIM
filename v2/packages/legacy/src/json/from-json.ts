import { phpFloat, PhpMap, type PhpValue } from '../value/value.ts';

/** json_decode gives up when arrays and objects are nested deeper than this. */
const maxDepth = 512;

const intMax = 2n ** 63n - 1n;
const intMin = -(2n ** 63n);

/**
 * One piece of JSON, and the space before it: a sign, the inside of a string, a number in its three parts, or a word
 * in small letters. As in php_json_scan(), whose space and numbers are those of JSON itself. A string takes every
 * character from the space on, except " and \.
 */
const piece =
  /[ \t\r\n]*(?:([[\]{},:])|"([ !#-[\]-\uFFFF]*(?:\\(?:["\\/bfnrt]|u[0-9A-Fa-f]{4})[ !#-[\]-\uFFFF]*)*)"|(-?(?:0|[1-9][0-9]*))(\.[0-9]+)?([eE][+-]?[0-9]+)?|(null|true|false))/y;

const words: Readonly<Record<string, null | boolean>> = { null: null, true: true, false: false };

const shortEscapes: Readonly<Record<string, string>> = { b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };

/** The text is no JSON for PHP. */
class NoJson extends Error {}

function unescape(inside: string): string {
  if (!inside.includes('\\')) return inside;
  const text = inside.replaceAll(/\\(?:u(.{4})|(.))/g, (_, code: string | undefined, sign: string) =>
    code === undefined ? (shortEscapes[sign] ?? sign) : String.fromCharCode(Number.parseInt(code, 16)),
  );
  // half of a surrogate pair is an error, not a character
  if (!text.isWellFormed()) throw new NoJson();
  return text;
}

/** A whole number is an int as long as it has 64 bits, and a float beyond. */
function numberOf(whole: string, more: string): PhpValue {
  if (more !== '') return phpFloat(Number(whole + more));
  // Number('-0') is a zero with a sign, which an int has not
  if (whole === '-0') return 0;
  if (whole.length < 16) return Number(whole);
  const value = BigInt(whole);
  if (value > intMax || value < intMin) return phpFloat(Number(whole));
  return Number.isSafeInteger(Number(value)) ? Number(value) : value;
}

type Piece = { readonly sign: string } | { readonly sign?: never; readonly value: PhpValue };

class Reader {
  readonly #text: string;
  readonly #objects: boolean;
  #at = 0;

  constructor(text: string, objects: boolean) {
    this.#text = text;
    this.#objects = objects;
  }

  #next(): Piece {
    piece.lastIndex = this.#at;
    const found = piece.exec(this.#text);
    if (!found) throw new NoJson();
    this.#at = piece.lastIndex;
    const [, sign, inside, whole, fraction = '', exponent = '', word] = found;
    if (sign !== undefined) return { sign };
    if (inside !== undefined) return { value: unescape(inside) };
    if (whole !== undefined) return { value: numberOf(whole, fraction + exponent) };
    return { value: words[word ?? ''] ?? null };
  }

  all(): PhpValue {
    const value = this.#value(this.#next(), 1);
    if (/[^ \t\r\n]/.test(this.#text.slice(this.#at))) throw new NoJson();
    return value;
  }

  #value(first: Piece, depth: number): PhpValue {
    if (first.sign === undefined) return first.value;
    if (depth >= maxDepth) throw new NoJson();
    if (first.sign === '[') return this.#list(depth + 1);
    if (first.sign === '{') return this.#map(depth + 1);
    throw new NoJson();
  }

  #list(depth: number): PhpValue {
    const list: PhpValue[] = [];
    let next = this.#next();
    if (next.sign === ']') return list;
    for (;;) {
      list.push(this.#value(next, depth));
      if (this.#goesOn(']')) next = this.#next();
      else return list;
    }
  }

  #map(depth: number): PhpValue {
    const map = new PhpMap();
    let next = this.#next();
    if (next.sign === '}') return map;
    for (;;) {
      if (next.sign !== undefined || typeof next.value !== 'string' || this.#next().sign !== ':') throw new NoJson();
      // PHP keeps such names for properties that are not public
      if (this.#objects && next.value.startsWith('\0')) throw new NoJson();
      map.set(next.value, this.#value(this.#next(), depth));
      if (this.#goesOn('}')) next = this.#next();
      else return map;
    }
  }

  /** Whether a comma follows. Otherwise it has to be the end. */
  #goesOn(end: string): boolean {
    const { sign } = this.#next();
    if (sign !== ',' && sign !== end) throw new NoJson();
    return sign === ',';
  }
}

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function charactersOf(json: string | Uint8Array): string | undefined {
  if (typeof json === 'string') return json.isWellFormed() ? json : undefined;
  try {
    return utf8.decode(json);
  } catch {
    return undefined;
  }
}

/**
 * json_decode($json, true). What was `{}` comes back as a PhpMap and what was `[]` as an array, and toPhpJson writes
 * both as PHP does: a map whose keys are 0 to n-1 in order becomes a list. A text that is no JSON gives null, and so
 * does the text `null`; PHP does not tell them apart either.
 *
 * With `objects` it is json_decode($json), without the second argument. The only difference in what is read is that a
 * key may not begin with a NUL. A map must then not be written again, because PHP would write each as an object.
 */
export function fromPhpJson(
  json: string | Uint8Array,
  { objects = false }: { readonly objects?: boolean } = {},
): PhpValue {
  const text = charactersOf(json);
  if (text === undefined) return null;
  try {
    return new Reader(text, objects).all();
  } catch (error) {
    if (error instanceof NoJson) return null;
    throw error;
  }
}
