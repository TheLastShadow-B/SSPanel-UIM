import { isBreak, isPrintable, isSpace } from './characters.ts';
import { analyzeScalar, type ScalarAnalysis } from './scalar-analysis.ts';

/** What the yaml extension asks for. libyaml takes another style when this one cannot hold the text. */
export type ScalarStyle = 'plain' | 'double-quoted' | 'literal';

/** Where a node stands. */
export interface Place {
  /** It is a key or a value of a map (mapping_context). */
  readonly mapping: boolean;
  /** It is a key in front of its ":" on one line (simple_key_context). */
  readonly simpleKey: boolean;
}

/** A scalar with everything that is known about it before it is written. */
export interface Scalar {
  readonly text: string;
  readonly style: ScalarStyle;
  readonly analysis: ScalarAnalysis;
}

export const scalar = (text: string, style: ScalarStyle): Scalar => ({
  text,
  style,
  analysis: text === '' ? emptyScalar : analyzeScalar(text),
});

const emptyScalar: ScalarAnalysis = {
  multiline: false,
  plainAllowed: true,
  singleQuotedAllowed: true,
  literalAllowed: false,
};

/** yaml.output_width: a space behind this column becomes a line break. */
const bestWidth = 80;
/** yaml.output_indent. */
const bestIndent = 2;

const escapes = new Map([
  [0x00, '0'],
  [0x07, 'a'],
  [0x08, 'b'],
  [0x09, 't'],
  [0x0a, 'n'],
  [0x0b, 'v'],
  [0x0c, 'f'],
  [0x0d, 'r'],
  [0x1b, 'e'],
  [0x22, '"'],
  [0x5c, '\\'],
  [0x85, 'N'],
  [0x2028, 'L'],
  [0x2029, 'P'],
]);

function escapeOf(code: number): string {
  const short = escapes.get(code);
  if (short !== undefined) return `\\${short}`;
  const [letter, width] = code <= 0xff ? ['x', 2] : code <= 0xffff ? ['u', 4] : ['U', 8];
  return `\\${letter}${code.toString(16).toUpperCase().padStart(width, '0')}`;
}

/**
 * The part of libyaml's emitter.c that yaml_emit can reach, with the settings the old panel uses:
 * block style, no tags, no anchors, UTF-8. Methods have the names of the C functions. The C code
 * takes a stream of events and keeps what to do next on a stack; here the caller's own calls are
 * that stack.
 */
export class Emitter {
  #out = '';
  #column = 0;
  #indent = -1;
  /** The last thing written was white space (emitter->whitespace). */
  #whitespace = true;
  /** Nothing but indentation, "-", "?" and ":" is on this line so far (emitter->indention). */
  #indention = true;

  get text(): string {
    return this.#out;
  }

  documentStart(): void {
    this.#writeIndent();
    this.#writeIndicator('---', { needsSpace: true });
  }

  documentEnd(): void {
    this.#writeIndent();
    this.#writeIndicator('...', { needsSpace: true });
    this.#writeIndent();
  }

  /** An empty array. It is always a list to the extension, so there is never a "{}". */
  emptySequence(): void {
    this.#writeIndicator('[', { needsSpace: true, isSpace: true });
    this.#writeIndicator(']');
  }

  /** yaml_emitter_emit_block_sequence_item, for all items. */
  blockSequence<T>(items: readonly T[], place: Place, writeItem: (item: T) => void): void {
    // A list that is the value of a key does not get an indentation of its own, unless it starts on
    // the line of a ":" that has its own line.
    const indentless = place.mapping && !this.#indention;
    this.#indented({ flow: false, indentless }, () => {
      for (const item of items) {
        this.#writeIndent();
        this.#writeIndicator('-', { needsSpace: true, isIndention: true });
        writeItem(item);
      }
    });
  }

  /** yaml_emitter_emit_block_mapping_key and _value, for all keys. */
  blockMapping<T>(entries: readonly (readonly [Scalar, T])[], writeValue: (value: T) => void): void {
    this.#indented({ flow: false, indentless: false }, () => {
      for (const [key, value] of entries) {
        this.#writeIndent();
        if (isSimpleKey(key)) {
          this.scalar(key, { mapping: true, simpleKey: true });
          this.#writeIndicator(':');
        } else {
          this.#writeIndicator('?', { needsSpace: true, isIndention: true });
          this.scalar(key, { mapping: true, simpleKey: false });
          this.#writeIndent();
          this.#writeIndicator(':', { needsSpace: true, isIndention: true });
        }
        writeValue(value);
      }
    });
  }

  /** yaml_emitter_select_scalar_style and yaml_emitter_process_scalar. */
  scalar({ text, style, analysis }: Scalar, { simpleKey }: Place): void {
    this.#indented({ flow: true, indentless: false }, () => {
      const foldable = !simpleKey;
      if (simpleKey && analysis.multiline) this.#writeDoubleQuoted(text, foldable);
      else if (style === 'plain' && analysis.plainAllowed) this.#writePlain(text, foldable);
      else if (style === 'plain' && analysis.singleQuotedAllowed) this.#writeSingleQuoted(text, foldable);
      else if (style === 'literal' && analysis.literalAllowed && !simpleKey) this.#writeLiteral(text);
      else this.#writeDoubleQuoted(text, foldable);
    });
  }

  /** yaml_emitter_increase_indent, and back again. */
  #indented({ flow, indentless }: { flow: boolean; indentless: boolean }, write: () => void): void {
    const before = this.#indent;
    if (before < 0) this.#indent = flow ? bestIndent : 0;
    else if (!indentless) this.#indent += bestIndent;
    write();
    this.#indent = before;
  }

  #put(character: string): void {
    this.#out += character;
    this.#column++;
  }

  #putBreak(character = '\n'): void {
    this.#out += character;
    this.#column = 0;
  }

  #writeIndent(): void {
    const indent = Math.max(this.#indent, 0);
    if (!this.#indention || this.#column > indent || (this.#column === indent && !this.#whitespace)) this.#putBreak();
    while (this.#column < indent) this.#put(' ');
    this.#whitespace = true;
    this.#indention = true;
  }

  #writeIndicator(
    indicator: string,
    { needsSpace = false, isSpace = false, isIndention = false }: Partial<Record<IndicatorOption, boolean>> = {},
  ): void {
    if (needsSpace && !this.#whitespace) this.#put(' ');
    for (const character of indicator) this.#put(character);
    this.#whitespace = isSpace;
    this.#indention = this.#indention && isIndention;
  }

  /** The analysis allows this style only for a text without line breaks, so the C code for those is left out. */
  #writePlain(text: string, foldable: boolean): void {
    if (!this.#whitespace) this.#put(' ');
    let afterSpace = false;
    for (let index = 0; index < text.length; index++) {
      const space = isSpace(text.charCodeAt(index));
      // the space itself is the line break: it is not written
      if (space && foldable && !afterSpace && this.#column > bestWidth && !isSpace(text.charCodeAt(index + 1))) {
        this.#writeIndent();
      } else {
        this.#put(text.charAt(index));
      }
      afterSpace = space;
    }
    this.#whitespace = false;
    this.#indention = false;
  }

  /**
   * The only line breaks that get here are LINE and PARAGRAPH SEPARATOR: the extension asks for the
   * literal style when there is a "\n", and CR and NEL are not printable.
   */
  #writeSingleQuoted(text: string, foldable: boolean): void {
    this.#writeIndicator("'", { needsSpace: true });
    let afterSpace = false;
    let afterBreak = false;
    for (let index = 0; index < text.length; index++) {
      const code = text.charCodeAt(index);
      if (isSpace(code)) {
        const inside = index > 0 && index < text.length - 1;
        const single = !afterSpace && !isSpace(text.charCodeAt(index + 1));
        if (foldable && single && inside && this.#column > bestWidth) this.#writeIndent();
        else this.#put(' ');
        afterSpace = true;
      } else if (isBreak(code)) {
        this.#putBreak(text.charAt(index));
        this.#indention = true;
        afterBreak = true;
      } else {
        if (afterBreak) this.#writeIndent();
        if (code === 0x27) this.#put("'");
        this.#put(text.charAt(index));
        this.#indention = false;
        afterSpace = false;
        afterBreak = false;
      }
    }
    if (afterBreak) this.#writeIndent();
    this.#writeIndicator("'");
    this.#whitespace = false;
    this.#indention = false;
  }

  #writeDoubleQuoted(text: string, foldable: boolean): void {
    this.#writeIndicator('"', { needsSpace: true });
    let afterSpace = false;
    let index = 0;
    for (const character of text) {
      const code = character.codePointAt(0) ?? 0;
      const next = text.charCodeAt(index + character.length);
      if (!isPrintable(code) || isBreak(code) || character === '"' || character === '\\') {
        for (const part of escapeOf(code)) this.#put(part);
        afterSpace = false;
      } else if (isSpace(code)) {
        const inside = index > 0 && index < text.length - 1;
        if (foldable && !afterSpace && inside && this.#column > bestWidth) {
          this.#writeIndent();
          // a space at the start of a line would be lost to a reader without this
          if (isSpace(next)) this.#put('\\');
        } else {
          this.#put(' ');
        }
        afterSpace = true;
      } else {
        this.#put(character);
        afterSpace = false;
      }
      index += character.length;
    }
    this.#writeIndicator('"');
    this.#whitespace = false;
    this.#indention = false;
  }

  #writeLiteral(text: string): void {
    this.#writeIndicator('|', { needsSpace: true });
    this.#writeIndicator(blockHints(text));
    this.#putBreak();
    this.#indention = true;
    this.#whitespace = true;
    let afterBreak = true;
    for (let index = 0; index < text.length; index++) {
      if (isBreak(text.charCodeAt(index))) {
        this.#putBreak(text.charAt(index));
        this.#indention = true;
        afterBreak = true;
      } else {
        if (afterBreak) this.#writeIndent();
        this.#put(text.charAt(index));
        this.#indention = false;
        afterBreak = false;
      }
    }
  }
}

type IndicatorOption = 'needsSpace' | 'isSpace' | 'isIndention';

/** yaml_emitter_check_simple_key: a longer key gets a line of its own, with "?" in front. libyaml counts bytes. */
const isSimpleKey = ({ text, analysis }: Scalar): boolean => !analysis.multiline && Buffer.byteLength(text) <= 128;

/**
 * yaml_emitter_write_block_scalar_hints: the indentation when the text starts with a space or a line
 * break, and what happens to the line breaks at its end: "-" there is none, "+" there are more than one.
 */
function blockHints(text: string): string {
  const first = text.charCodeAt(0);
  const last = text.charCodeAt(text.length - 1);
  const indentation = isSpace(first) || isBreak(first) ? String(bestIndent) : '';
  if (!isBreak(last)) return `${indentation}-`;
  return text.length === 1 || isBreak(text.charCodeAt(text.length - 2)) ? `${indentation}+` : indentation;
}
