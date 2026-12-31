/*
 * What detect.c of PHP's yaml extension takes for something other than text. yaml_emit puts such a
 * string between double quotes. These are the extension's own rules, not those of YAML: "1,5" is a
 * number here, and "1e5" is not. A string that contains NUL is left out of them, because the
 * emitter puts it between double quotes anyway.
 */

const nulls = new Set(['', '~', 'NULL', 'Null', 'null']);

const booleans = new Set(
  'Y y YES Yes yes TRUE True true ON On on N n NO No no FALSE False false OFF Off off'.split(' '),
);

// scalar_is_numeric. Spaces and tabs around a number do not count, except behind .nan and .inf.
const notANumber = /^[ \t]*(?:\.nan|\.NaN|\.NAN)$/;
const infinity = /^[ \t]*[+-]?(?:\.inf|\.Inf|\.INF)$/;

// Zero, binary, hexadecimal and octal; "_" may stand anywhere after the prefix.
const specialInt = /^[+-]?(?:0|0b[01_]+|0x[0-9A-Fa-f_]+|0[0-7_]+)$/;

// Decimal, with "_" or "," between the digits, or in base 60 such as 1:30:00, which may start with ":".
// Then a fraction, which in base 10 may be empty and may have an exponent. The exponent needs its
// sign and must not be a single 0. Only the last part may be missing altogether.
const decimal = /^[+-]?(?:0|[1-9][0-9_,]*)?(?:\.[0-9_]*(?:[eE][+-](?!0$)[0-9]+)?|(?::[0-5]?[0-9])+(?:\.[0-9_]*)?)$/;
const decimalInt = /^[+-]?[1-9][0-9_,]*$/;

function isNumeric(text: string): boolean {
  if (notANumber.test(text) || infinity.test(text)) return true;
  // the extension looks for a lone "." before it cuts the spaces behind it, so ". " is a number and " ." is not
  if (/^[ \t]*\.$/.test(text)) return false;
  const trimmed = text.replace(/^[ \t]+/, '').replace(/[ \t]+$/, '');
  return specialInt.test(trimmed) || decimalInt.test(trimmed) || decimal.test(trimmed);
}

// scalar_is_timestamp. A date alone needs two digits for month and day; before a time one is enough.
// The seconds may have any number of digits, even none, as soon as something follows them.
const dateOnly = /^[ \t]*\d{4}-\d{2}-\d{2}$/;
const dateAndMinutes = String.raw`^[ \t]*\d{4}-\d{1,2}-\d{1,2}(?:[Tt]|[ \t]+)\d{1,2}:\d{2}:`;
const zone = String.raw`(?:Z[ \t]*|[+-](?:\d{1,2}|\d{4})(?::\d{2}[ \t]*)?)`;
const dateTime = new RegExp(
  String.raw`${dateAndMinutes}(?:\d{2}|\d*(?:\.\d*[ \t]*|[ \t]+)|\d*(?:\.\d*)?[ \t]*${zone})$`,
);

/** detect_scalar_type() finds a type: null, a number, a boolean or a timestamp. */
export const looksLikeAnotherType = (text: string): boolean =>
  nulls.has(text) || isNumeric(text) || booleans.has(text) || dateOnly.test(text) || dateTime.test(text);
