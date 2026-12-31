/*
 * The character classes of libyaml's yaml_private.h, for the code of a character.
 * NaN stands for the end of the string, where libyaml sees the NUL behind it.
 */

export const isSpace = (code: number): boolean => code === 0x20;

/** IS_BREAK: CR, LF, NEL, LINE SEPARATOR and PARAGRAPH SEPARATOR. */
export const isBreak = (code: number): boolean =>
  code === 0x0a || code === 0x0d || code === 0x85 || code === 0x2028 || code === 0x2029;

/** IS_BLANKZ: a space, a tab, a line break, NUL or the end. */
export const isBlankOrEnd = (code: number): boolean =>
  isSpace(code) || code === 0x09 || code === 0 || Number.isNaN(code) || isBreak(code);

/**
 * IS_PRINTABLE. A tab is not, and neither is anything outside the BMP: the macro knows no character
 * of four bytes. That is why an emoji always becomes \U0001F600.
 */
export const isPrintable = (code: number): boolean =>
  code === 0x0a ||
  (code >= 0x20 && code <= 0x7e) ||
  (code >= 0xa0 && code <= 0xd7ff) ||
  (code >= 0xe000 && code <= 0xfffd && code !== 0xfeff);
