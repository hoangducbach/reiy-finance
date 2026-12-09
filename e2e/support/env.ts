/**
 * Where the suite finds the BFF and the mock upstream, and the dummy secrets the BFF was started
 * with. Defaults match a host run against published ports; docker-compose.e2e.yml sets them all.
 */
export const BFF_URL = (process.env.BFF_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
export const MOCK_URL = (process.env.MOCK_URL ?? 'http://localhost:4010').replace(/\/+$/, '');

/** Obvious dummy values; they must never show up in any BFF response. */
export const DUMMY_SECRETS = {
  coingecko: process.env.E2E_COINGECKO_KEY ?? 'e2e-dummy-cg-key',
  finnhub: process.env.E2E_FINNHUB_KEY ?? 'e2e-dummy-finnhub-key',
  marketstack: process.env.E2E_MARKETSTACK_KEY ?? 'e2e-dummy-marketstack-key',
  jupiter: process.env.E2E_JUPITER_KEY ?? 'e2e-dummy-jupiter-key',
} as const;
