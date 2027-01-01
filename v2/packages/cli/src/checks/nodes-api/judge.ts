import { canaries } from '@panel/dataset';
import { isObject } from '../../lib/json.ts';

const brief = (value: unknown): string => {
  const text = value === undefined ? 'nothing' : JSON.stringify(value);
  // what a check prints can be read by everybody
  if (canaries.some((canary) => text.includes(canary.text))) return 'a secret';
  return text.length > 120 ? `${text.slice(0, 117)}...` : text;
};

/** Counts what was compared, one for each number, word or empty place, and keeps what was not equal. */
export class Judge {
  passed = 0;
  total = 0;
  readonly differences: string[] = [];

  /** One thing that is so or is not. `difference` says what is wrong, without a secret in it. */
  holds(isSo: boolean, difference: string): void {
    this.total++;
    if (isSo) this.passed++;
    else this.differences.push(difference);
  }

  /** Two values in every part of them: a name that only one of them has is a difference too. */
  equal(expected: unknown, got: unknown, where: string): void {
    if (Array.isArray(expected) && Array.isArray(got)) {
      this.holds(expected.length === got.length, `${where}: ${expected.length} expected, ${got.length} there`);
      for (let at = 0; at < Math.min(expected.length, got.length); at++) {
        this.equal(expected[at], got[at], `${where}[${at}]`);
      }
      return;
    }
    if (isObject(expected) && isObject(got)) {
      const names = new Set([...Object.keys(expected), ...Object.keys(got)]);
      if (names.size === 0) this.holds(true, where);
      for (const name of names) {
        const own = (one: typeof got): unknown => (Object.hasOwn(one, name) ? one[name] : undefined);
        this.equal(own(expected), own(got), `${where}.${name}`);
      }
      return;
    }
    this.holds(
      expected === got && expected !== undefined,
      `${where}: ${brief(expected)} expected, ${brief(got)} answered`,
    );
  }
}
