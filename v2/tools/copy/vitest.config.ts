import { defineConfig } from 'vitest/config';

// The tests against a running copy. `panel check unit` does not see them: without a copy they cannot pass.
export default defineConfig({
  test: { root: import.meta.dirname, include: ['flows/**/*.flow.ts'], testTimeout: 20_000, hookTimeout: 20_000 },
});
