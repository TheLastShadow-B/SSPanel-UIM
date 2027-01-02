import type { Part } from '../../src/part.ts';

const part: Part = {
  code: ['apps/api/src/features/session/**/*.ts', '!apps/api/src/features/session/fixture.ts'],
  tests: [
    'apps/api/src/features/session/**/*.test.ts',
    // it measures real time, so on a busy machine it could fail by itself and make a change look noticed;
    // same-work.test.ts says the same without a clock
    '!apps/api/src/features/session/timing.test.ts',
    // it goes through all of the panel for every kind of account, and everything it notices here others notice sooner
    '!apps/api/src/features/session/secrets.test.ts',
  ],
  // the texts that are published, and the line of the feature in the registry
  secondCheck: { name: 'openapi' },
};
export default part;
