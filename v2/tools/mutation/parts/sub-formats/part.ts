import type { Part } from '../../src/part.ts';

const folder = 'apps/api/src/features/subscription';
/** What the file of an app says: its nodes, their addresses and what stands around them. */
const part: Part = {
  code: [
    `${folder}/formats/*.ts`,
    `${folder}/format.ts`,
    `${folder}/profile.ts`,
    `${folder}/nodes.ts`,
    `${folder}/entry-groups.ts`,
  ],
  tests: [
    `${folder}/formats/*.test.ts`,
    `${folder}/profile.test.ts`,
    `${folder}/nodes.test.ts`,
    `${folder}/entry-groups.test.ts`,
    `${folder}/index.test.ts`,
  ],
  // `entry-groups` and `levels` are about which nodes a customer gets, with which address
  secondCheck: {
    name: 'recordings',
    args: ['sub-clash', 'sub-surge', 'sub-request/entry-groups', 'sub-request/levels'],
  },
};
export default part;
