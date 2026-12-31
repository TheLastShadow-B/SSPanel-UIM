import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { object, parseJson } from '../../lib/json.ts';
import { v2 } from '../../lib/paths.ts';
import type { Check } from '../../runner/check.ts';
import { judge } from './judge.ts';
import { readCases } from './read.ts';

const check: Check = {
  name: 'legacy',
  goal: 'packages/legacy writes JSON, ETags, YAML and times byte for byte as PHP wrote them for the cases in cases.json',
  needs: [],
  run() {
    const file = object(parseJson(readFileSync(resolve(import.meta.dirname, 'cases.json'), 'utf8')), 'cases.json');
    const reference = parseJson(readFileSync(resolve(v2, 'tools/reference/versions.json'), 'utf8'));
    const cases = readCases(file);
    const differences = judge(cases);
    const passed = cases.length - differences.length;
    // the cases are only right for the PHP that wrote them
    const current = isDeepStrictEqual(file['versions'], reference);
    if (!current) {
      differences.unshift(
        'cases.json was written by another reference than tools/reference/versions.json names; renew it as docs/legacy.md says',
      );
    }
    return Promise.resolve({ passed: passed + (current ? 1 : 0), total: cases.length + 1, differences });
  },
};
export default check;
