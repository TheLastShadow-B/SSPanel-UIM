import type { Part } from '../../src/part.ts';
import nodeWrite from '../node-write/part.ts';

const folder = 'apps/api/src/features/node-api';
const without = (files: readonly string[]): string[] => files.map((file) => `!${file}`);

/** Everything else of this feature: who may ask, and what nodes hear. A new file is here until it is named there. */
const part: Part = {
  code: [`${folder}/*.ts`, ...without([`${folder}/fixture.ts`, `${folder}/cost-fixture.ts`, ...nodeWrite.code])],
  // processor time is near the limit in one run and not in the next, so it would notice by chance
  tests: [`${folder}/*.test.ts`, ...without([`${folder}/customers-time.test.ts`, ...nodeWrite.tests])],
  // without mod_mu-read/limit-window, which waits for a minute
  secondCheck: {
    name: 'recordings',
    args: ['access', 'detect-rules', 'etag', 'limits', 'node-info', 'ping', 'probe-config', 'routing', 'users'].map(
      (file) => `mod_mu-read/${file}`,
    ),
  },
};
export default part;
