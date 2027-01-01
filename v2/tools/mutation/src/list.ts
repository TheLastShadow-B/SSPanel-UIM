import { nameOf, type Change } from './changes.ts';

/** A change that may stay unnoticed, and why. */
export interface Line {
  readonly file: string;
  readonly place: string;
  readonly change: string;
  readonly reason: string;
}

/** One line for each change, with four columns between tabs. A line that begins with # is a remark. */
export function readList(text: string): Line[] {
  const seen = new Set<string>();
  return text.split('\n').flatMap((line, index) => {
    if (line.trim() === '' || line.startsWith('#')) return [];
    const [file, place, change, reason, ...more] = line.split('\t');
    if (!file || !place || !change || more.length > 0) {
      throw new Error(`line ${index + 1} of the list does not have the columns file, place, change and reason`);
    }
    if (!reason?.trim()) throw new Error(`line ${index + 1} of the list gives no reason`);
    const name = nameOf({ file, place, change });
    if (seen.has(name)) throw new Error(`line ${index + 1} of the list says the same as one before it`);
    seen.add(name);
    return [{ file, place, change, reason }];
  });
}

export interface Comparison {
  /** Unnoticed, and the list does not say why. */
  readonly unexplained: readonly Change[];
  /** Unnoticed, and the list says why. */
  readonly explained: readonly Change[];
  /** Lines of the list that are no longer needed, each with what is wrong with it. */
  readonly stale: readonly { readonly line: Line; readonly why: string }[];
}

/** `all` is every change that was tried, `unnoticed` those of them that nothing noticed. */
export function compare(all: readonly Change[], unnoticed: readonly Change[], list: readonly Line[]): Comparison {
  const known = new Set(all.map(nameOf));
  const open = new Set(unnoticed.map(nameOf));
  const listed = new Set(list.map(nameOf));
  return {
    unexplained: unnoticed.filter((change) => !listed.has(nameOf(change))),
    explained: unnoticed.filter((change) => listed.has(nameOf(change))),
    stale: list.flatMap((line) => {
      if (open.has(nameOf(line))) return [];
      return [{ line, why: known.has(nameOf(line)) ? 'it is noticed now' : 'there is no such change' }];
    }),
  };
}
