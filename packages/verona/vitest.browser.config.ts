import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

// Browser test in headless Chromium: the test page plays the Testcenter host (see test-browser/). Needs the built
// player (npm run build) and a Chromium for Playwright (npx playwright install chromium).
export default defineConfig({
  test: {
    include: ['test-browser/**/*.test.ts'],
    globalSetup: ['test-browser/setup.ts'],
    browser: { enabled: true, headless: true, provider: playwright(), instances: [{ browser: 'chromium' }] }
  }
});
