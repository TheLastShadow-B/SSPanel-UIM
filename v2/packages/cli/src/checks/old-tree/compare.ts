import { createHash } from 'node:crypto';

/** Reads the output of `git ls-tree -r`: "<mode> blob <hash>\t<path>" on each line. */
export function readList(text: string): Map<string, string> {
  const list = new Map<string, string>();
  for (const line of text.split('\n').filter(Boolean)) {
    const match = /^\d{6} blob ([0-9a-f]{40})\t(.+)$/.exec(line);
    const [, hash, path] = match ?? [];
    if (hash === undefined || path === undefined) throw new Error(`cannot read this line of the list: ${line}`);
    list.set(path, hash);
  }
  return list;
}

/** The name git gives to a file's content. */
export const gitHash = (content: Buffer): string =>
  createHash('sha1').update(`blob ${content.length}\0`).update(content).digest('hex');

/** One line for each path that is changed, missing or new. `read` gives undefined for a file that is not there. */
export function compare(
  expected: ReadonlyMap<string, string>,
  present: readonly string[],
  read: (path: string) => Buffer | undefined,
): string[] {
  const differences: string[] = [];
  for (const [path, hash] of expected) {
    const content = read(path);
    if (content === undefined) differences.push(`${path} is missing`);
    else if (gitHash(content) !== hash) differences.push(`${path} is changed`);
  }
  for (const path of present) if (!expected.has(path)) differences.push(`${path} is new`);
  return differences;
}
