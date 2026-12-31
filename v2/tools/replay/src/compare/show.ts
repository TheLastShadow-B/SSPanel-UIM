// How values and the place where two texts part are shown to a person, each on one line.

/** Characters shown on each side of the place. */
const around = 60;

const unseen = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;
/** Characters that nobody could see are written as in JSON. */
const visible = (text: string): string =>
  text.replaceAll(unseen, (char) => {
    const known = JSON.stringify(char).slice(1, -1);
    return known === char ? Array.from({ length: char.length }, (_, i) => unit(char.charCodeAt(i))).join('') : known;
  });
const unit = (code: number): string => `\\u${code.toString(16).padStart(4, '0')}`;

const start = (text: string): string => (text.length > around ? `${text.slice(0, around)}…` : text);
const end = (text: string): string => (text.length > around ? `…${text.slice(-around)}` : text);

/** One value of a row or a header. */
export function value(text: string | null): string {
  if (text === null) return 'NULL';
  return `"${visible(text.length > 2 * around ? `${text.slice(0, 2 * around)}…` : text)}"`;
}

/** Where two texts part: how many bytes they share, without cutting a character of UTF-8 in two. */
export function sharedBytes(a: Buffer, b: Buffer): number {
  let at = 0;
  while (at < a.length && at < b.length && a[at] === b[at]) at++;
  const inside = (byte: number | undefined): boolean => byte !== undefined && (byte & 0xc0) === 0x80;
  while (at > 0 && (inside(a[at]) || inside(b[at]))) at--;
  return at;
}

/** The end of what is the same in both, and how each goes on. */
export function parting(old: Buffer, now: Buffer, shared = sharedBytes(old, now)): readonly string[] {
  const rest = (bytes: Buffer): string => {
    const text = bytes.subarray(shared, shared + 4 * around + 4).toString();
    return text === '' ? '(ends here)' : start(visible(text));
  };
  const before = old.subarray(Math.max(0, shared - 4 * around), shared).toString();
  return [
    ...(before === '' ? [] : [`same until  ${end(visible(before))}`]),
    `old panel   ${rest(old)}`,
    `new panel   ${rest(now)}`,
  ];
}

/** Two values of which one replaces the other: whole when they are short, otherwise where they part. */
export function pair(old: string | null, now: string | null): readonly string[] {
  if (old !== null && now !== null && Math.max(old.length, now.length) > 2 * around) {
    return parting(Buffer.from(old), Buffer.from(now));
  }
  return [`old panel   ${value(old)}`, `new panel   ${value(now)}`];
}
