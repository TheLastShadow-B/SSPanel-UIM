import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['{apps,packages,tools}/**/*.test.ts'],
    // a test marked "only" would silently switch the others off
    allowOnly: false,
    // only for a test that hangs: some start the whole program several times, which is slow on a small machine
    testTimeout: 20_000,
    hookTimeout: 20_000,
  },
});
