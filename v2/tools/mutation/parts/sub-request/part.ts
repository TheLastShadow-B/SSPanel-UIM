import type { Part } from '../../src/part.ts';

const folder = 'apps/api/src/features/subscription';
/** What surrounds the file: who gets one, the limits, the line of those who wait, the headers, the log and the notice. */
const part: Part = {
  code: [`${folder}/index.ts`, `${folder}/mount.ts`, `${folder}/customer.ts`, `${folder}/log.ts`],
  tests: [
    `${folder}/mount.test.ts`,
    `${folder}/line.test.ts`,
    `${folder}/server.test.ts`,
    `${folder}/log.test.ts`,
    `${folder}/index.test.ts`,
  ],
  // not `sub-window`, which waits for a minute: how long a limit holds is decided in access/limits.ts
  secondCheck: { name: 'recordings', args: ['sub-request'] },
};
export default part;
