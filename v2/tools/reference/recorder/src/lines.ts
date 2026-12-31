/** Texts and bytes on lines that a person can read and that lose nothing. */

const fits = 100;
// characters that a terminal or an editor hides, moves or changes
const unseen = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\ufffd]/u;

const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
function asText(bytes: Buffer): string | undefined {
  try {
    return decoder.decode(bytes);
  } catch {
    return undefined;
  }
}

const percent = (byte: number): string => `%${byte.toString(16).toUpperCase().padStart(2, '0')}`;
const percentAll = (text: string): string => [...Buffer.from(text)].map(percent).join('');

/** Everything that cannot be seen becomes %XX, and so does the percent sign. */
export function escape(bytes: Buffer): string {
  const text = asText(bytes);
  if (text === undefined) {
    return [...bytes]
      .map((byte) => (byte < 0x20 || byte > 0x7e || byte === 0x25 ? percent(byte) : String.fromCharCode(byte)))
      .join('');
  }
  return Array.from(text, (char) => (char === '%' || unseen.test(char) ? percentAll(char) : char)).join('');
}

export function unescape(text: string): Buffer {
  const parts = text.split(/%([0-9A-F]{2})/);
  if (parts.some((part, index) => index % 2 === 0 && part.includes('%'))) throw new Error('a % without two digits');
  return Buffer.concat(parts.map((part, index) => (index % 2 === 0 ? Buffer.from(part) : Buffer.from(part, 'hex'))));
}

/** A value on the rest of a line: `= text`, `% text with %XX`, `is empty` or `is null`. */
export function writeValue(value: string | null): string {
  if (value === null) return 'is null';
  if (value === '') return 'is empty';
  return unseen.test(value) || value.trim() !== value ? `% ${escapeEnds(value)}` : `= ${value}`;
}

function escapeEnds(value: string): string {
  const [, start = '', middle = '', end = ''] = /^(\s*)([^]*?)(\s*)$/.exec(value) ?? [];
  return percentAll(start) + escape(Buffer.from(middle)) + percentAll(end);
}

export function readValue(text: string): string | null {
  if (text === 'is null') return null;
  if (text === 'is empty') return '';
  if (text.startsWith('= ')) return text.slice(2);
  if (text.startsWith('% ')) return unescape(text.slice(2)).toString();
  throw new Error('a value begins with =, % or is');
}

// --- bodies ------------------------------------------------------------------

/** Where a JSON value ends, and its parts with what stands before each of them. */
interface Shape {
  readonly from: number;
  readonly to: number;
  readonly parts: readonly { readonly from: number; readonly value: Shape }[];
}

/** Only for text that is known to be JSON. */
function shapeOf(text: string, start: number): Shape {
  const blank = /\s/;
  let at = start;
  const skip = (): void => {
    while (blank.test(text[at] ?? '')) at++;
  };
  const string = (): void => {
    at++;
    while (text[at] !== '"') at += text[at] === '\\' ? 2 : 1;
    at++;
  };
  skip();
  const open = text[at];
  if (open === '"') {
    string();
  } else if (open !== '{' && open !== '[') {
    while (at < text.length && !/[\s,\]}]/.test(text[at] ?? '')) at++;
  } else {
    const parts: { from: number; value: Shape }[] = [];
    at++;
    for (;;) {
      const from = at;
      skip();
      if (text[at] === '}' || text[at] === ']') break;
      if (text[at] === ',') {
        at++;
        continue;
      }
      if (open === '{') {
        string();
        skip();
        at++;
      }
      const value = shapeOf(text, at);
      at = value.to;
      parts.push({ from, value });
    }
    at++;
    return { from: start, to: at, parts };
  }
  return { from: start, to: at, parts: [] };
}

/** A JSON text in pieces that fit on a line: joined, they are the text again. */
function split(text: string, { from, to, parts }: Shape): string[] {
  if (to - from <= fits || parts.length === 0) return [text.slice(from, to)];
  const pieces = [text.slice(from, parts[0]?.from)];
  for (const [index, part] of parts.entries()) {
    // the comma, and any space, stay with what is before them
    const end = parts[index + 1]?.from ?? to - 1;
    const [first = '', ...more] = split(text, part.value);
    const own = [text.slice(part.from, part.value.from) + first, ...more];
    own.push((own.pop() ?? '') + text.slice(part.value.to, end));
    pieces.push(...own);
  }
  return [...pieces, text.slice(to - 1, to)];
}

const isJson = (text: string): boolean => {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
};

/**
 * The lines of a body. `> text` is text without an end of line, `| text` has one after it, and in `% text` every
 * %XX is a byte. Put together they are the body. A long JSON text is cut where a person would cut it.
 */
export function writeBody(body: Buffer): string[] {
  const text = asText(body);
  if (text === undefined) return [`% ${escape(body)}`];
  if (text.length > fits && !text.includes('\n') && isJson(text) && !unseen.test(text)) {
    const shape = shapeOf(text, 0);
    const pieces = split(text, shape);
    pieces.push((pieces.pop() ?? '') + text.slice(shape.to));
    return pieces.map((piece) => `> ${piece}`);
  }
  const lines = text.split('\n');
  return lines.flatMap((line, index) => {
    const last = index === lines.length - 1;
    if (unseen.test(line.replaceAll('\t', ''))) return [`% ${escape(Buffer.from(last ? line : `${line}\n`))}`];
    if (last) return line === '' ? [] : [`> ${line}`];
    return [line === '' ? '|' : `| ${line}`];
  });
}

export const isBodyLine = (line: string): boolean => /^(> |\|$|\| |% )/.test(line);

export const readBody = (lines: readonly string[]): Buffer =>
  Buffer.concat(
    lines.map((line) => {
      if (line.startsWith('% ')) return unescape(line.slice(2));
      return Buffer.from(line.slice(2) + (line.startsWith('|') ? '\n' : ''));
    }),
  );
