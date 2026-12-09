import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * End-to-end suite: runs against a live BFF (BFF_URL) and the mock upstream (MOCK_URL). Kept out
 * of the root `npm test`, whose include list only covers packages/*\/src and apps/*\/src.
 *
 *   npx vitest run --config e2e/vitest.config.ts
 */
export default defineConfig({
  test: {
    root: fileURLToPath(new URL('.', import.meta.url)),
    include: ['tests/**/*.e2e.test.ts'],
    environment: 'node',
    globalSetup: ['support/global-setup.ts'],
    // One BFF process and one mock request log are shared, so files run one at a time; tests
    // that count upstream calls rely on nothing else hitting the mock meanwhile.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 120_000,
  },
});
