import { describe, expect, it } from 'vitest';
import { bff, expectApiError, mock } from '../support/client';
import { DUMMY_SECRETS } from '../support/env';
import { catalog } from '../support/fixtures';
import type { DataBody } from '../support/types';

const { quotes, unknown, rateLimited, upstreamError } = catalog.referencePrice;

interface ReferencePriceQuote {
  symbol: string;
  priceUsd: number;
  session: string;
  updatedAtIso: string;
  sourceProvider: string;
}

describe('GET /api/reference-price/{symbol}', () => {
  it('returns the Finnhub quote for a US ticker', async () => {
    const response = await bff<DataBody<ReferencePriceQuote>>('/api/reference-price/NVDA');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toMatch(/\S/);
    expect(response.body.data).toEqual({
      symbol: 'NVDA',
      priceUsd: quotes.NVDA.c,
      session: expect.stringMatching(/^(REGULAR|PRE_MARKET|AFTER_HOURS|CLOSED)$/),
      updatedAtIso: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      sourceProvider: 'finnhub_mvp',
    });
  });

  it('normalizes the symbol (trim, uppercase)', async () => {
    const response = await bff<DataBody<ReferencePriceQuote>>('/api/reference-price/tsla');
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({ symbol: 'TSLA', priceUsd: quotes.TSLA.c });
  });

  it('sends the key in the X-Finnhub-Token header, never in the URL', async () => {
    const since = await mock.mark();
    // Unknown symbols are not cached, so this always reaches Finnhub.
    expect((await bff(`/api/reference-price/${unknown}`)).status).toBe(404);
    expect((await bff('/api/reference-price/AAPL')).status).toBe(200);
    const calls = await mock.requests({ since, upstream: 'finnhub' });
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) {
      expect(call.headers['x-finnhub-token']).toBe(DUMMY_SECRETS.finnhub);
      expect(call.url).not.toContain(DUMMY_SECRETS.finnhub);
      expect(call.query).not.toHaveProperty('token');
    }
    // Cached for 60 s: a second read in the same test does not call Finnhub again.
    const before = (await mock.requests({ since, upstream: 'finnhub' })).length;
    expect((await bff('/api/reference-price/AAPL')).status).toBe(200);
    expect(await mock.requests({ since, upstream: 'finnhub' })).toHaveLength(before);
  });

  it('maps an unknown symbol (all-zero quote) to 404 NOT_FOUND', async () => {
    expectApiError(await bff(`/api/reference-price/${unknown}`), 404, 'NOT_FOUND');
  });

  it.each(['N1!', 'TOOLONGSYMBOL', 'BRK-B'])('rejects symbol %s with 400', async (symbol) => {
    const since = await mock.mark();
    expectApiError(await bff(`/api/reference-price/${symbol}`), 400, 'BAD_REQUEST');
    expect(await mock.requests({ since, upstream: 'finnhub' })).toEqual([]);
  });

  it('maps a Finnhub 429 to 429 RATE_LIMITED', async () => {
    expectApiError(await bff(`/api/reference-price/${rateLimited}`), 429, 'RATE_LIMITED');
  });

  it('maps a Finnhub 500 to 502 UPSTREAM_ERROR', async () => {
    const response = await bff(`/api/reference-price/${upstreamError}`);
    expectApiError(response, 502, 'UPSTREAM_ERROR');
    expect(response.text).not.toContain('internal error for token');
  });
});
