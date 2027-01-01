import { defineConfig } from 'vitest/config';

// The cases of `panel check connections`. `panel check unit` does not see them: they need servers of their own.
export default defineConfig({
  test: {
    root: import.meta.dirname,
    include: ['*.case.ts'],
    allowOnly: false,
    testTimeout: 30_000,
    // the database servers are still being set up when the first case starts
    hookTimeout: 90_000,
  },
});
