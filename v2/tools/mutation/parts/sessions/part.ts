import type { Part } from '../../src/part.ts';

const part: Part = {
  code: ['apps/api/src/sessions/**/*.ts', 'apps/api/src/access/**/*.ts'],
  tests: [
    'apps/api/src/sessions/**/*.test.ts',
    'apps/api/src/access/**/*.test.ts',
    // who is let in is seen from outside: with made-up callers, and with real sessions
    'apps/api/src/app.test.ts',
    'apps/api/src/features/session/{session,sign-in,known,replica}.test.ts',
  ],
};
export default part;
