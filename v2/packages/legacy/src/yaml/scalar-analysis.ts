import { isBlankOrEnd, isBreak, isPrintable, isSpace } from './characters.ts';

export interface ScalarAnalysis {
  readonly multiline: boolean;
  readonly plainAllowed: boolean;
  readonly singleQuotedAllowed: boolean;
  readonly literalAllowed: boolean;
}

const startIndicators = new Set(Array.from('#,[]{}&*!|>\'"%@`', (character) => character.charCodeAt(0)));
const [question, colon, dash, hash] = [0x3f, 0x3a, 0x2d, 0x23];

/**
 * yaml_emitter_analyze_scalar() in libyaml's emitter.c: which styles can hold this text. It is never
 * empty here. libyaml also works out what is allowed inside [ ] and { }; yaml_emit only ever writes
 * those for empty arrays, so that part is left out.
 */
export function analyzeScalar(text: string): ScalarAnalysis {
  // "---" and "..." at the start are the marks of a document
  let indicators = text.startsWith('---') || text.startsWith('...');
  let lineBreaks = false;
  let special = false;
  let spaceBeforeBreak = false;
  let breakBeforeSpace = false;
  let previousSpace = false;
  let previousBreak = false;
  let afterBlank = true;

  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    const beforeBlank = isBlankOrEnd(text.charCodeAt(index + 1));
    if (index === 0) {
      if (startIndicators.has(code)) indicators = true;
      if ((code === question || code === colon || code === dash) && beforeBlank) indicators = true;
    } else {
      if (code === colon && beforeBlank) indicators = true;
      if (code === hash && afterBlank) indicators = true;
    }

    // half of a surrogate pair is not printable either, so this holds for characters outside the BMP too
    if (!isPrintable(code)) special = true;

    const space = isSpace(code);
    const lineBreak = isBreak(code);
    if (lineBreak) lineBreaks = true;
    if (space && previousBreak) breakBeforeSpace = true;
    if (lineBreak && previousSpace) spaceBeforeBreak = true;
    previousSpace = space;
    previousBreak = lineBreak;
    afterBlank = isBlankOrEnd(code);
  }

  const first = text.charCodeAt(0);
  const last = text.charCodeAt(text.length - 1);
  const edges = isSpace(first) || isBreak(first) || isSpace(last) || isBreak(last);
  const onlyDoubleQuoted = spaceBeforeBreak || special;
  return {
    multiline: lineBreaks,
    plainAllowed: !indicators && !lineBreaks && !edges && !onlyDoubleQuoted,
    singleQuotedAllowed: !breakBeforeSpace && !onlyDoubleQuoted,
    literalAllowed: !isSpace(last) && !onlyDoubleQuoted,
  };
}
