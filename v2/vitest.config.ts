import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['{apps,packages,tools}/**/*.test.ts'],
    // a test marked "only" would silently switch the others off
    allowOnly: false,
  },
});
