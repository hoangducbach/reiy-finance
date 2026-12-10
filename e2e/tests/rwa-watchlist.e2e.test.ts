/**
 * `GET /api/rwa/watchlist` (API.md "Market data"): the command hub's watchlist from memory. The
 * mock market is the one the Command Feed tests use: the S&P 500 ETF has two tokens below or near
 * its $600 NYSE close, Paused Corp's only mint is paused, and NVIDIA trades above its close.
 */
import { describe, expect, it } from 'vitest';
import { bff, mock } from '../support/client';
import {
  ATTRIBUTION,
  COMMAND_FEED,
  FEED_ONDO,
  FEED_XSTOCK,
  PAUSED_MINT,
  RWA,
  catalog,
} from '../support/fixtures';
import type { BffResponse } from '../support/client';

interface WatchlistToken {
  mint: string;
  symbol: string;
  issuerId: string | null;
  priceUsd: number | null;
  reserveUsd: number | null;
  premiumPct: number | null;
  safety: {
    tradable: boolean;
    blockedReason: string | null;
    isPaused: boolean;
    permanentDelegate: string | null;
    transferHookProgramId: string | null;
  } | null;
}

interface WatchlistBody {
  data: {
    updatedAt: string;
    session: string;
    assets: {
      assetId: string;
      assetName: string;
      ticker: string;
      assetImage: string | null;
      reference: { closeUsd: number; date: string } | null;
      displayMint: string | null;
      tokens: WatchlistToken[];
    }[];
  };
  attribution: string;
}

/** A cold hub answers 503 until its first evaluation is done; the client retries like the UI. */
async function readWatchlist(): Promise<BffResponse<WatchlistBody>> {
  const deadline = Date.now() + 15_000;
  for (;;) {
    const response = await bff<WatchlistBody>('/api/rwa/watchlist');
    if (response.status !== 503 || Date.now() > deadline) return response;
    expect(response.headers.get('retry-after')).toBe('5');
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

describe('GET /api/rwa/watchlist', () => {
  it('returns every watched asset with tokens, prices, gap to the close and safety', async () => {
    const response = await readWatchlist();

    expect(response.status, response.text).toBe(200);
    expect(response.headers.get('cache-control')).toBe('public, max-age=0, s-maxage=15');
    expect(response.body.attribution).toBe(ATTRIBUTION);
    const { data } = response.body;
    expect(Number.isNaN(Date.parse(data.updatedAt))).toBe(false);
    expect(['REGULAR', 'PRE_MARKET', 'AFTER_HOURS', 'CLOSED']).toContain(data.session);

    const etf = data.assets.find((asset) => asset.assetId === COMMAND_FEED.rwa);
    expect(etf).toMatchObject({
      assetName: COMMAND_FEED.name,
      ticker: COMMAND_FEED.ticker,
      reference: {
        closeUsd: catalog.referencePrice.closes.SPY,
        date: catalog.referencePrice.closeDate,
      },
      displayMint: FEED_XSTOCK.mint,
    });
    expect(etf!.tokens.map((token) => token.mint).sort()).toEqual(
      [FEED_XSTOCK.mint, FEED_ONDO.mint].sort(),
    );
    for (const token of etf!.tokens) {
      expect(token.priceUsd).toBeGreaterThan(0);
      // Premium vs the close, from the same price the row shows.
      expect(token.premiumPct).toBeCloseTo((token.priceUsd! / 600 - 1) * 100, 9);
      expect(token.safety).toMatchObject({ tradable: true, blockedReason: null });
    }
    // CoinGecko sends `spyx`/`spyon`; every surface shows the issuer's spelling.
    expect(etf!.tokens.map((token) => token.symbol).sort()).toEqual(
      [FEED_XSTOCK.displaySymbol, FEED_ONDO.displaySymbol].sort(),
    );
    expect(etf!.tokens.find((token) => token.mint === FEED_XSTOCK.mint)).toMatchObject({
      symbol: FEED_XSTOCK.displaySymbol,
      issuerId: 'xstocks',
      reserveUsd: Number(FEED_XSTOCK.reserveUsd),
    });

    const paused = data.assets.find((asset) => asset.assetId === RWA.paused);
    expect(paused?.displayMint).toBeNull();
    expect(paused?.tokens.find((token) => token.mint === PAUSED_MINT)?.safety).toMatchObject({
      tradable: false,
      blockedReason: 'MINT_PAUSED_BY_ISSUER',
      isPaused: true,
    });
  });

  it('serves a warm hub from memory, without new market or reference calls', async () => {
    expect((await readWatchlist()).status).toBe(200);
    const since = await mock.mark();
    const response = await bff<WatchlistBody>('/api/rwa/watchlist');
    expect(response.status, response.text).toBe(200);

    const calls = (await mock.requests({ since })).filter(
      (call) =>
        call.upstream === 'marketstack' ||
        (call.upstream === 'coingecko' && call.path.startsWith('/rwas')),
    );
    expect(calls).toEqual([]);
  });
});
