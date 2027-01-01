import type { Part } from '../../src/part.ts';

const part: Part = {
  code: ['packages/legacy/src/**/*.ts', '!packages/legacy/src/testing/**'],
  tests: ['packages/legacy/**/*.test.ts'],
  // the cases that PHP answered once
  secondCheck: { name: 'legacy' },
};
export default part;
