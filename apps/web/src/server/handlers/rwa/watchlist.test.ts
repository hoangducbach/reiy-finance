import type { AssetSnapshot } from '@reiy/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEMO_ASSET_ID } from '@/server/commands/demo';
import { createCommandHub } from '@/server/commands/hub';
import type { CommandWatchlistView } from '@/server/commands/hub';
import {
  ASSET_ID,
  NVDAON,
  NVDAX,
  NVIDIA_TOKENS,
  REGULAR_SESSION_MS,
  address,
  eodQuote,
  fakeCoinGecko as fakeHubCoinGecko,
  fakePriceHub,
  fakeSafetyHub,
  nvidiaDetail,
  pausedReport,
  safeReport,
} from '@/server/commands/test-support';
import { withErrorHandling } from '@/server/http';
import { get, readJson } from './testing';
import { handleWatchlist } from './watchlist';

const NVIDIA: AssetSnapshot = {
  assetId: ASSET_ID,
  assetName: 'NVIDIA',
  ticker: 'NVDA',
  assetImage: 'https://example.com/nvda.png',
  reference: { closeUsd: 100, date: '2026-12-08' },
  tokens: [
    {
      mint: NVDAX,
      symbol: 'NVDAx',
      issuerId: 'xstocks-ecosystem',
      priceUsd: 99,
      reserveUsd: 1_000_000,
      safety: safeReport(NVDAX, { permanentDelegate: address(50) }),
    },
    {
      mint: NVDAON,
      symbol: 'NVDAon',
      issuerId: 'ondo-tokenized-assets',
      priceUsd: 101,
      reserveUsd: 2_000_000,
      safety: pausedReport(NVDAON),
    },
  ],
};

const UNPRICED: AssetSnapshot = {
  assetId: 'tesla',
  assetName: 'Tesla',
  ticker: 'TSLA',
  assetImage: null,
  reference: null,
  tokens: [
    {
      mint: address(60),
      symbol: 'TSLAx',
      issuerId: null,
      priceUsd: 400,
      reserveUsd: null,
      safety: null,
    },
  ],
};

function call(readWatchlist: () => Promise<CommandWatchlistView | null>) {
  const hub = { readWatchlist: vi.fn(readWatchlist) };
  const handler = withErrorHandling((request: Request) => handleWatchlist(request, () => hub));
  return { hub, response: handler(get('/api/rwa/watchlist')) };
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('handleWatchlist', () => {
  it('returns the warm hub watchlist with premiums, safety and attribution', async () => {
    const { hub, response } = call(async () => ({
      assets: [NVIDIA, UNPRICED],
      session: 'REGULAR',
      updatedAtMs: REGULAR_SESSION_MS,
    }));
    const res = await response;

    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('public, max-age=0, s-maxage=15');
    expect(hub.readWatchlist).toHaveBeenCalledTimes(1);
    expect(await readJson(res)).toEqual({
      attribution: 'Powered by CoinGecko API',
      data: {
        updatedAt: '2026-12-08T16:00:00.000Z',
        session: 'REGULAR',
        assets: [
          {
            assetId: ASSET_ID,
            assetName: 'NVIDIA',
            ticker: 'NVDA',
            assetImage: 'https://example.com/nvda.png',
            reference: { closeUsd: 100, date: '2026-12-08' },
            // NVDAon is paused, so NVDAx is the token the feed would show.
            displayMint: NVDAX,
            tokens: [
              {
                mint: NVDAX,
                symbol: 'NVDAx',
                issuerId: 'xstocks-ecosystem',
                priceUsd: 99,
                reserveUsd: 1_000_000,
                premiumPct: expect.closeTo(-1, 9),
                safety: {
                  tradable: true,
                  blockedReason: null,
                  isPaused: false,
                  inMultiplierTransitionWindow: false,
                  isToken2022: true,
                  permanentDelegate: address(50),
                  transferHookProgramId: null,
                },
              },
              {
                mint: NVDAON,
                symbol: 'NVDAon',
                issuerId: 'ondo-tokenized-assets',
                priceUsd: 101,
                reserveUsd: 2_000_000,
                premiumPct: expect.closeTo(1, 9),
                safety: expect.objectContaining({
                  tradable: false,
                  blockedReason: 'MINT_PAUSED_BY_ISSUER',
                  isPaused: true,
                }),
              },
            ],
          },
          {
            assetId: 'tesla',
            assetName: 'Tesla',
            ticker: 'TSLA',
            assetImage: null,
            reference: null,
            displayMint: null,
            tokens: [
              {
                mint: address(60),
                symbol: 'TSLAx',
                issuerId: null,
                priceUsd: 400,
                reserveUsd: null,
                // No NYSE close: no premium. Unknown safety stays null.
                premiumPct: null,
                safety: null,
              },
            ],
          },
        ],
      },
    });
  });

  it('answers 503 UPSTREAM_ERROR with Retry-After while the hub is still loading', async () => {
    const res = await call(async () => null).response;
    expect(res.status).toBe(503);
    expect(res.headers.get('retry-after')).toBe('5');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect((await readJson(res)).error?.code).toBe('UPSTREAM_ERROR');
  });

  it('keeps 5xx answers generic when the hub throws', async () => {
    const res = await call(async () => Promise.reject(new Error('the command hub is closed')))
      .response;
    expect(res.status).toBe(500);
    expect(await readJson(res)).toEqual({
      error: { code: 'INTERNAL_ERROR', message: 'Internal server error' },
    });
  });
});

describe('handleWatchlist with a real command hub', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: REGULAR_SESSION_MS });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts a cold hub, leaves the devnet demo asset out and reuses the warm hub', async () => {
    const demoMint = address(41);
    const coingecko = fakeHubCoinGecko({
      details: [nvidiaDetail(NVIDIA_TOKENS)],
      prices: { [NVDAX]: '99', [NVDAON]: '100' },
      reserves: { [NVDAX]: '1000000', [NVDAON]: '2000000' },
      wallets: {},
    });
    const hub = createCommandHub({
      coingecko,
      referencePrice: { getQuote: async (symbol) => eodQuote(symbol, 100) },
      priceHub: fakePriceHub().hub,
      safetyHub: fakeSafetyHub({ [NVDAX]: safeReport(NVDAX), [NVDAON]: safeReport(NVDAON) }).hub,
      inspectSafetyMany: async () => new Map(),
      now: () => Date.now(),
      demo: {
        settings: { mint: demoMint, priceUsd: 99, referenceUsd: 100 },
        safetyHub: fakeSafetyHub({ [demoMint]: safeReport(demoMint) }).hub,
      },
      log: () => {},
    });
    const handler = (): Promise<Response> => handleWatchlist(get('/api/rwa/watchlist'), () => hub);

    const first = await readJson(await handler());
    const data = first.data as { assets: { assetId: string; displayMint: string | null }[] };
    expect(data.assets).toEqual([
      expect.objectContaining({ assetId: ASSET_ID, displayMint: NVDAX }),
    ]);
    expect(data.assets.map((asset) => asset.assetId)).not.toContain(DEMO_ASSET_ID);

    const calls = coingecko.onchainTokenPrices.mock.calls.length;
    expect((await handler()).status).toBe(200);
    expect(coingecko.onchainTokenPrices).toHaveBeenCalledTimes(calls);
    hub.close();
  });
});
