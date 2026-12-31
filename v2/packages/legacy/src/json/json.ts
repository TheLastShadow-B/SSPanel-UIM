import { floatText } from '../float/float.ts';
import { intText, PhpEncodeError, PhpFloat, readArray, refuseNonValue, textOf, type PhpValue } from '../value/value.ts';

/** json_encode gives up when arrays are nested deeper than this. */
const maxDepth = 512;

/** Everything json_encode does not write as it is: control characters, `"`, `\`, `/`, and all beyond ASCII. DEL stays. */
const special = /[^ !#-.0-[\]-~\x7F]/g;

const shortEscapes: Readonly<Record<string, string>> = {
  '"': String.raw`\"`,
  '\\': String.raw`\\`,
  '/': String.raw`\/`,
  '\b': String.raw`\b`,
  '\f': String.raw`\f`,
  '\n': String.raw`\n`,
  '\r': String.raw`\r`,
  '\t': String.raw`\t`,
};

// a character outside the BMP is two units here, and PHP writes it as those two as well
const escapeUnit = (unit: string): string =>
  shortEscapes[unit] ?? `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`;

const quote = (text: string): string => `"${text.replace(special, escapeUnit)}"`;

function encode(value: PhpValue, depth: number): string {
  refuseNonValue(value);
  if (value === null) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number' || typeof value === 'bigint') return intText(value);
  if (typeof value === 'string' || value instanceof Uint8Array) return quote(textOf(value));
  if (value instanceof PhpFloat) {
    if (!Number.isFinite(value.value)) throw new PhpEncodeError('JSON has no infinity and no NAN');
    return floatText(value.value, 'e');
  }

  if (depth === maxDepth) throw new PhpEncodeError(`arrays are nested deeper than ${maxDepth}`);
  const array = readArray(value);
  let text = '';
  if (array.list) {
    for (const item of array.list) text += `${text && ','}${encode(item, depth + 1)}`;
    return `[${text}]`;
  }
  for (const [key, item] of array.entries) {
    text += `${text && ','}${quote(textOf(key))}:${encode(item, depth + 1)}`;
  }
  return `{${text}}`;
}

/** json_encode($value), without flags, as slim/http's withJson writes the answers to the nodes. */
export const toPhpJson = (value: PhpValue): string => encode(value, 0);

/** The same for a value that will stand inside so many arrays, which count towards the depth. */
export const toPhpJsonInside = (levels: number, value: PhpValue): string => encode(value, levels);
