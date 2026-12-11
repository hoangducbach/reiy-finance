import { describe, expect, it } from 'vitest';
import { bff, expectApiError, mock } from '../support/client';
import { DUMMY_SECRETS } from '../support/env';
import { catalog } from '../support/fixtures';
import type { DataBody } from '../support/types';

// The e2e BFF runs with MARKETSTACK_API_KEY, so the reference feed is the Marketstack
// end-of-day adapter (no FINNHUB_API_KEY here; with both keys Finnhub is primary).
const { closes, closeDate, unknown, rateLimited, upstreamError } = catalog.referencePrice;

interface ReferencePriceQuote {
  symbol: string;
  priceUsd: number;
  session: string;
  updatedAtIso: string;
  sourceProvider: string;
  priceKind?: string;
}

describe('GET /api/reference-price/{symbol}', () => {
  it('returns the Marketstack end-of-day close for a US ticker', async () => {
    const response = await bff<DataBody<ReferencePriceQuote>>('/api/reference-price/NVDA');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toMatch(/\S/);
    expect(response.body.data).toEqual({
      symbol: 'NVDA',
      priceUsd: closes.NVDA,
      session: expect.stringMatching(/^(REGULAR|PRE_MARKET|AFTER_HOURS|CLOSED)$/),
      updatedAtIso: `${closeDate}T00:00:00.000Z`,
      sourceProvider: 'marketstack_eod',
      priceKind: 'eod_close',
    });
  });

  it('normalizes the symbol (trim, uppercase)', async () => {
    const response = await bff<DataBody<ReferencePriceQuote>>('/api/reference-price/tsla');
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({ symbol: 'TSLA', priceUsd: closes.TSLA });
  });

  it('sends the key only as the access_key parameter Marketstack requires, then caches', async () => {
    const since = await mock.mark();
    // Unknown symbols are not cached, so this always reaches Marketstack.
    expect((await bff(`/api/reference-price/${unknown}`)).status).toBe(404);
    expect((await bff('/api/reference-price/AAPL')).status).toBe(200);
    const calls = await mock.requests({ since, upstream: 'marketstack' });
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) {
      expect(call.path).toBe('/eod/latest');
      expect(call.query.access_key).toBe(DUMMY_SECRETS.marketstack);
      expect(JSON.stringify(call.headers)).not.toContain(DUMMY_SECRETS.marketstack);
    }
    // Cached until the next close is due: a second read does not call Marketstack again.
    const before = (await mock.requests({ since, upstream: 'marketstack' })).length;
    expect((await bff('/api/reference-price/AAPL')).status).toBe(200);
    expect(await mock.requests({ since, upstream: 'marketstack' })).toHaveLength(before);
  });

  it('maps a symbol Marketstack has no close for to 404 NOT_FOUND', async () => {
    expectApiError(await bff(`/api/reference-price/${unknown}`), 404, 'NOT_FOUND');
  });

  it.each(['N1!', 'TOOLONGSYMBOL', 'BRK-B'])('rejects symbol %s with 400', async (symbol) => {
    const since = await mock.mark();
    expectApiError(await bff(`/api/reference-price/${symbol}`), 400, 'BAD_REQUEST');
    expect(await mock.requests({ since, upstream: 'marketstack' })).toEqual([]);
  });

  it('maps a Marketstack 429 to 429 RATE_LIMITED', async () => {
    expectApiError(await bff(`/api/reference-price/${rateLimited}`), 429, 'RATE_LIMITED');
  });

  it('maps a Marketstack 500 to 502 UPSTREAM_ERROR without echoing upstream text', async () => {
    const response = await bff(`/api/reference-price/${upstreamError}`);
    expectApiError(response, 502, 'UPSTREAM_ERROR');
    expect(response.text).not.toContain('internal error for key');
  });
});
