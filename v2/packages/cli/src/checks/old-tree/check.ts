import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { projectFiles } from '../../lib/files.ts';
import { root } from '../../lib/paths.ts';
import type { Check } from '../../runner/check.ts';
import { compare, readList } from './compare.ts';

// files.txt is the output of: git ls-tree -r 9175298e -- <these paths>
const paths = 'app config db public resources src storage tests composer.json composer.lock xcat'.split(' ');

const check: Check = {
  name: 'old-tree',
  goal: 'the old PHP tree, which is the specification, is exactly as it was at commit 9175298e',
  needs: [],
  async run() {
    const expected = readList(readFileSync(resolve(import.meta.dirname, 'files.txt'), 'utf8'));
    const present = await projectFiles(paths);
    const differences = compare(expected, present, (path) => {
      try {
        return readFileSync(resolve(root, path));
      } catch {
        return undefined;
      }
    });
    const total = new Set([...expected.keys(), ...present]).size;
    return { passed: total - differences.length, total, differences };
  },
};
export default check;
