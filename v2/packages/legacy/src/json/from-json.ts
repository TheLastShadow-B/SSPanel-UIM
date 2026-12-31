import { phpFloat, PhpMap, type PhpValue } from '../value/value.ts';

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

/** The text is no JSON for PHP. The message is what json_last_error_msg() says about it. */
export class PhpDecodeError extends Error {
  override readonly name = 'PhpDecodeError';
}

const wrong = {
  syntax: 'Syntax error',
  depth: 'Maximum stack depth exceeded',
  bracket: 'State mismatch (invalid or malformed JSON)',
  control: 'Control character error, possibly incorrectly encoded',
  bytes: 'Malformed UTF-8 characters, possibly incorrectly encoded',
  surrogate: 'Single unpaired UTF-16 surrogate in unicode escape',
  name: 'The decoded property name is invalid',
} as const;

const no = (what: keyof typeof wrong): PhpDecodeError => new PhpDecodeError(wrong[what]);

/** A string up to where it ends or something in it is wrong. */
const goodString =
  /"[ !#-[\]-\uFFFF]*(?:\\(?:["\\/bfnrt]|u(?:(?:[0-9A-CEFa-cef][0-9A-Fa-f]|[dD][0-7])[0-9A-Fa-f]{2}|[dD][89ABab][0-9A-Fa-f]{2}\\u[dD][C-Fc-f][0-9A-Fa-f]{2}))[ !#-[\]-\uFFFF]*)*/y;

function unescape(inside: string): string {
  if (!inside.includes('\\')) return inside;
  const text = inside.replaceAll(/\\(?:u(.{4})|(.))/g, (_, code: string | undefined, sign: string) =>
    code === undefined ? (shortEscapes[sign] ?? sign) : String.fromCharCode(Number.parseInt(code, 16)),
  );
  // half of a surrogate pair is an error, not a character
  if (!text.isWellFormed()) throw no('surrogate');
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

export interface PhpDecodeOptions {
  /** json_decode($json) instead of json_decode($json, true). */
  readonly objects?: boolean;
  /** One more than the levels that arrays and objects may have. */
  readonly depth?: number;
}

class Reader {
  readonly #text: string;
  /** The text goes on, with bytes that are no UTF-8. */
  readonly #isCut: boolean;
  readonly #objects: boolean;
  readonly #depth: number;
  #at = 0;

  constructor({ text, isCut }: Characters, { objects = false, depth = 512 }: PhpDecodeOptions) {
    this.#text = text;
    this.#isCut = isCut;
    this.#objects = objects;
    this.#depth = depth;
  }

  /** What php_json_scan() says about what comes next, which is no piece of JSON. */
  #complaint(): PhpDecodeError {
    let at = this.#at;
    while (/[ \t\r\n]/.test(this.#text.charAt(at))) at++;
    const isString = this.#text.charAt(at) === '"';
    if (isString) {
      goodString.lastIndex = at;
      at += goodString.exec(this.#text)?.[0].length ?? 0;
    }
    const sign = this.#text.charAt(at);
    if (sign === '') return no(this.#isCut ? 'bytes' : isString ? 'control' : 'syntax');
    if (sign < ' ') return no('control');
    return no(isString && /^\\u[0-9A-Fa-f]{4}/.test(this.#text.slice(at, at + 6)) ? 'surrogate' : 'syntax');
  }

  #next(): Piece {
    piece.lastIndex = this.#at;
    const found = piece.exec(this.#text);
    if (!found) throw this.#complaint();
    this.#at = piece.lastIndex;
    const [, sign, inside, whole, fraction = '', exponent = '', word] = found;
    if (sign !== undefined) return { sign };
    if (inside !== undefined) return { value: unescape(inside) };
    if (whole !== undefined) return { value: numberOf(whole, fraction + exponent) };
    return { value: words[word ?? ''] ?? null };
  }

  all(): PhpValue {
    const value = this.#value(this.#next(), 1);
    if (this.#isCut || /[^ \t\r\n]/.test(this.#text.slice(this.#at))) {
      this.#next();
      throw no('syntax');
    }
    return value;
  }

  #value(first: Piece, depth: number): PhpValue {
    if (first.sign === undefined) return first.value;
    if (first.sign !== '[' && first.sign !== '{') throw no('syntax');
    if (depth >= this.#depth) throw no('depth');
    return first.sign === '[' ? this.#list(depth + 1) : this.#map(depth + 1);
  }

  #list(depth: number): PhpValue {
    const list: PhpValue[] = [];
    let next = this.#next();
    if (next.sign === ']') return list;
    if (next.sign === '}') throw no('bracket');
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
    if (next.sign === ']') throw no('bracket');
    for (;;) {
      if (next.sign !== undefined || typeof next.value !== 'string' || this.#next().sign !== ':') throw no('syntax');
      const value = this.#value(this.#next(), depth);
      // PHP keeps such names for properties that are not public
      if (this.#objects && next.value.startsWith('\0')) throw no('name');
      map.set(next.value, value);
      if (this.#goesOn('}')) next = this.#next();
      else return map;
    }
  }

  /** Whether a comma follows. Otherwise it has to be the end. */
  #goesOn(end: string): boolean {
    const { sign } = this.#next();
    if (sign !== ',' && sign !== end) throw no(sign === ']' || sign === '}' ? 'bracket' : 'syntax');
    return sign === ',';
  }
}

/** The characters of a text up to the first byte that is no UTF-8, and whether there is one. */
interface Characters {
  readonly text: string;
  readonly isCut: boolean;
}

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const anyBytes = new TextDecoder('utf-8', { ignoreBOM: true });

/** What the decoder writes for bytes that are no UTF-8. A text can also have it by itself. */
const placeholder = '\uFFFD';
const placeholderBytes = Buffer.from(placeholder);

function charactersOf(json: string | Uint8Array): Characters {
  if (typeof json === 'string') {
    // half of a surrogate pair has no UTF-8
    const good = /^\P{Cs}*/u.exec(json)?.[0] ?? '';
    return { text: good, isCut: good.length < json.length };
  }
  try {
    return { text: utf8.decode(json), isCut: false };
  } catch {
    const text = anyBytes.decode(json);
    let end = 0;
    let bytes = 0;
    for (;;) {
      const next = text.indexOf(placeholder, end);
      bytes += Buffer.byteLength(text.slice(end, next));
      if (!placeholderBytes.equals(json.subarray(bytes, bytes + placeholderBytes.length))) {
        return { text: text.slice(0, next), isCut: true };
      }
      bytes += placeholderBytes.length;
      end = next + placeholder.length;
    }
  }
}

/** json_decode() with JSON_THROW_ON_ERROR: a PhpDecodeError says what PHP says. The result is that of `fromPhpJson`. */
export const decodePhpJson = (json: string | Uint8Array, options: PhpDecodeOptions = {}): PhpValue =>
  new Reader(charactersOf(json), options).all();

/**
 * json_decode($json, true). What was `{}` comes back as a PhpMap and what was `[]` as an array, and toPhpJson writes
 * both as PHP does: a map whose keys are 0 to n-1 in order becomes a list. A text that is no JSON gives null, and so
 * does the text `null`; PHP does not tell them apart either.
 *
 * With `objects` it is json_decode($json), without the second argument. The only difference in what is read is that a
 * key may not begin with a NUL. A map must then not be written again, because PHP would write each as an object.
 */
export function fromPhpJson(json: string | Uint8Array, options: PhpDecodeOptions = {}): PhpValue {
  try {
    return decodePhpJson(json, options);
  } catch (error) {
    if (error instanceof PhpDecodeError) return null;
    throw error;
  }
}
