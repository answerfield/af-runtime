import { defineConfig } from 'vitest/config';

// End-to-end test against the Testcenter from compose.yml; run through run.mjs (npm run test:testcenter).
export default defineConfig({
  test: { include: ['testcenter.intern.test.ts'], environment: 'node', testTimeout: 120_000 }
});
