import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // Mirrors the `@/*` path alias of apps/web/tsconfig.json.
    alias: { '@': fileURLToPath(new URL('./apps/web/src', import.meta.url)) },
  },
  // apps/web/tsconfig.json keeps `jsx: preserve` for Next; tests need React's automatic runtime.
  oxc: { jsx: { runtime: 'automatic' } },
  test: {
    include: [
      'packages/*/src/**/*.test.ts',
      'apps/*/src/**/*.test.{ts,tsx}',
      'scripts/**/*.test.ts',
    ],
    environment: 'node',
    restoreMocks: true,
  },
});
