import { describe, expect, it } from 'vitest';
import { bff, expectApiError, mock, uniqueInt } from '../support/client';
import { DUMMY_SECRETS } from '../support/env';
import { RWA, XSTOCK_MINT, catalog } from '../support/fixtures';
import type { DataBody } from '../support/types';

interface MarketItem {
  id: string;
  asset_type: string;
  name: string;
  symbol: string;
  tokenized_market_data: { current_price: number };
}

/** Cached market data must say how long a shared cache may keep it. */
function expectCacheControl(headers: Headers): void {
  expect(headers.get('cache-control')).toMatch(/\S/);
}

describe('GET /api/rwa/screener', () => {
  it('asks upstream for per_page=250 by default', async () => {
    const since = await mock.mark();
    // An issuer no other request uses, so the BFF cache has no entry for this key yet.
    const issuer = `e2e-issuer-${uniqueInt()}`;
    const response = await bff<DataBody<MarketItem[]>>(`/api/rwa/screener?issuer=${issuer}`);
    expect(response.status).toBe(200);
    expect(response.body.data).toEqual([]);
    const calls = await mock.requests({ since, upstream: 'coingecko' });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.query).toEqual({ issuer, per_page: '250' });
  });

  it('returns the markets and serves a repeated query from the BFF cache', async () => {
    const since = await mock.mark();
    // A per_page no other request uses, so the BFF cache has no entry for this key yet.
    const query = `/api/rwa/screener?page=1&asset_type=stock&per_page=${uniqueInt(100, 249)}`;
    const first = await bff<DataBody<MarketItem[]>>(query);

    expect(first.status).toBe(200);
    expectCacheControl(first.headers);
    expect(first.body.data.map((item) => item.id)).toEqual([RWA.xstock, RWA.paused]);
    expect(first.body.data[0]).toMatchObject({
      asset_type: 'stock',
      symbol: 'NVDA',
      tokenized_market_data: { current_price: Number(catalog.prices.xstock) },
    });

    const calls = await mock.requests({ since, upstream: 'coingecko' });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      path: '/rwas/markets',
      query: { page: '1', asset_type: 'stock' },
      headers: { 'x-cg-pro-api-key': DUMMY_SECRETS.coingecko },
    });

    // Same query again: served from the BFF cache, upstream is not called.
    const second = await bff<DataBody<MarketItem[]>>(query);
    expect(second.status).toBe(200);
    expect(second.body).toEqual(first.body);
    expect(await mock.requests({ since, upstream: 'coingecko' })).toHaveLength(1);
  });

  it('forwards issuer, order and per_page', async () => {
    const since = await mock.mark();
    const perPage = String(uniqueInt(10, 99));
    const response = await bff<DataBody<MarketItem[]>>(
      `/api/rwa/screener?issuer=tessera&order=market_cap_desc&per_page=${perPage}`,
    );
    expect(response.status).toBe(200);
    expect(response.body.data.map((item) => item.id)).toEqual(['gold-tokenized-commodity']);
    const [call] = await mock.requests({ since, upstream: 'coingecko' });
    expect(call?.query).toMatchObject({
      issuer: 'tessera',
      order: 'market_cap_desc',
      per_page: perPage,
    });
  });

  it.each([
    ['per_page above 250', 'per_page=251'],
    ['per_page 0', 'per_page=0'],
    ['unknown asset_type', 'asset_type=bond'],
    ['non-numeric page', 'page=abc'],
  ])('rejects %s with 400 BAD_REQUEST', async (_label, query) => {
    expectApiError(await bff(`/api/rwa/screener?${query}`), 400, 'BAD_REQUEST');
  });
});

describe('GET /api/rwa/issuers', () => {
  it('returns the issuer list', async () => {
    const response = await bff<DataBody<{ id: string; name: string }[]>>('/api/rwa/issuers');
    expect(response.status).toBe(200);
    expectCacheControl(response.headers);
    expect(response.body.data).toEqual(catalog.issuers);
  });
});

/** Image base URL of the CoinGecko mock (e2e/mock-upstream/coingecko.mjs). */
const MOCK_IMAGES = 'https://mock-upstream.invalid/images';

describe('GET /api/rwa/issuers/{id}', () => {
  it('returns only id, name and the small logo, never the token list', async () => {
    const since = await mock.mark();
    const response = await bff<DataBody<Record<string, unknown>>>('/api/rwa/issuers/xstocks');
    expect(response.status).toBe(200);
    expectCacheControl(response.headers);
    expect(response.body).toEqual({
      data: { id: 'xstocks', name: 'xStocks', image: `${MOCK_IMAGES}/issuers/xstocks-small.png` },
    });
    // At most one upstream call: a repeat within 300 s is served from the BFF cache.
    const calls = await mock.requests({ since, upstream: 'coingecko' });
    expect(calls.length).toBeLessThanOrEqual(1);
    for (const call of calls) expect(call.path).toBe('/rwas/issuers/xstocks');
  });

  it('maps an unknown issuer to 404 NOT_FOUND', async () => {
    expectApiError(await bff(`/api/rwa/issuers/e2e-no-such-issuer`), 404, 'NOT_FOUND');
  });

  it('rejects an invalid id with 400 BAD_REQUEST before calling upstream', async () => {
    const since = await mock.mark();
    expectApiError(await bff('/api/rwa/issuers/bad%20id!'), 400, 'BAD_REQUEST');
    expect(await mock.requests({ since })).toEqual([]);
  });
});

describe('GET /api/rwa/assets/{id}', () => {
  it('returns the asset with solanaTokens (only tokens with a Solana mint)', async () => {
    const response = await bff<
      DataBody<{
        id: string;
        tokens: unknown[];
        solanaTokens: { id: string; solanaMint: string }[];
      }>
    >(`/api/rwa/assets/${RWA.xstock}`);

    expect(response.status).toBe(200);
    expectCacheControl(response.headers);
    expect(response.body.data.id).toBe(RWA.xstock);
    // The image set passes through unchanged: the asset sheet shows the `small` logo.
    expect(response.body.data).toMatchObject({
      image: {
        thumb: `${MOCK_IMAGES}/${RWA.xstock}-thumb.png`,
        small: `${MOCK_IMAGES}/${RWA.xstock}-small.png`,
        large: `${MOCK_IMAGES}/${RWA.xstock}-large.png`,
      },
    });
    expect(response.body.data.tokens).toHaveLength(2);
    expect(response.body.data.solanaTokens).toHaveLength(1);
    expect(response.body.data.solanaTokens[0]).toMatchObject({
      id: 'nvidia-xstock',
      solanaMint: XSTOCK_MINT,
    });
  });

  it('resolves a Solana platform given as { contract_address }', async () => {
    const response = await bff<DataBody<{ solanaTokens: { solanaMint: string }[] }>>(
      `/api/rwa/assets/${RWA.paused}`,
    );
    expect(response.status).toBe(200);
    expect(response.body.data.solanaTokens.map((t) => t.solanaMint)).toHaveLength(1);
  });

  it('maps an unknown RWA to 404 NOT_FOUND', async () => {
    expectApiError(await bff(`/api/rwa/assets/${RWA.unknown}`), 404, 'NOT_FOUND');
  });

  it('rejects an invalid id with 400 BAD_REQUEST before calling upstream', async () => {
    const since = await mock.mark();
    expectApiError(await bff('/api/rwa/assets/bad%20id!'), 400, 'BAD_REQUEST');
    expect(await mock.requests({ since })).toEqual([]);
  });

  it('maps an upstream 429 to 429 RATE_LIMITED', async () => {
    expectApiError(await bff(`/api/rwa/assets/${RWA.rateLimited}`), 429, 'RATE_LIMITED');
  });

  it('maps an upstream 500 to a generic 502 UPSTREAM_ERROR (upstream text never leaks)', async () => {
    const response = await bff(`/api/rwa/assets/${RWA.upstreamError}`);
    expectApiError(response, 502, 'UPSTREAM_ERROR');
    expect(response.text).not.toContain('internal error while serving key');
  });
});

describe('GET /api/rwa/assets/{id}/tickers', () => {
  it('always sends depth=true and returns cost-to-move data', async () => {
    const page = uniqueInt();
    const since = await mock.mark();
    const response = await bff<DataBody<{ name: string; tickers: Record<string, unknown>[] }>>(
      `/api/rwa/assets/${RWA.xstock}/tickers?order=volume_asc&page=${page}`,
    );
    expect(response.status).toBe(200);
    expectCacheControl(response.headers);
    expect(response.body.data.tickers.length).toBeGreaterThan(0);
    expect(response.body.data.tickers[0]).toHaveProperty('cost_to_move_up_usd');

    const [call] = await mock.requests({ since, upstream: 'coingecko' });
    expect(call).toMatchObject({
      path: `/rwas/${RWA.xstock}/tickers`,
      query: { depth: 'true', order: 'volume_asc', page: String(page) },
    });
  });

  it('ignores a client attempt to turn depth off', async () => {
    const since = await mock.mark();
    const response = await bff(
      `/api/rwa/assets/${RWA.xstock}/tickers?depth=false&page=${uniqueInt()}`,
    );
    expect(response.status).toBe(200);
    const [call] = await mock.requests({ since, upstream: 'coingecko' });
    expect(call?.query.depth).toBe('true');
  });

  it('rejects an invalid order with 400', async () => {
    expectApiError(
      await bff(`/api/rwa/assets/${RWA.xstock}/tickers?order=random`),
      400,
      'BAD_REQUEST',
    );
  });
});

describe('GET /api/rwa/assets/{id}/chart', () => {
  type Chart = DataBody<{
    tokenized_prices: number[][];
    tokenized_market_caps: number[][];
    tokenized_total_volumes: number[][];
  }>;

  it('defaults to days=1', async () => {
    const since = await mock.mark();
    const response = await bff<Chart>(`/api/rwa/assets/${RWA.paused}/chart`);
    expect(response.status).toBe(200);
    expectCacheControl(response.headers);
    expect(response.body.data.tokenized_prices.length).toBeGreaterThan(0);
    expect(response.body.data.tokenized_prices[0]).toHaveLength(2);
    const calls = await mock.requests({ since, upstream: 'coingecko' });
    // Another test may have cached days=1 already; when upstream was called it got days=1.
    for (const call of calls) expect(call.query.days).toBe('1');
  });

  it.each(['7', '365', 'max'])('accepts days=%s', async (days) => {
    const response = await bff<Chart>(`/api/rwa/assets/${RWA.xstock}/chart?days=${days}`);
    expect(response.status).toBe(200);
    expect(response.body.data.tokenized_market_caps.length).toBeGreaterThan(0);
  });

  it('forwards interval', async () => {
    // 8..300 days: no other test asks for these, so the BFF cache has no entry yet.
    const days = uniqueInt(8, 300);
    const since = await mock.mark();
    const response = await bff(`/api/rwa/assets/${RWA.xstock}/chart?days=${days}&interval=daily`);
    expect(response.status).toBe(200);
    const [call] = await mock.requests({ since, upstream: 'coingecko' });
    expect(call?.query).toMatchObject({ days: String(days), interval: 'daily' });
  });

  it.each(['0', '366', '-1', '1.5', 'week'])('rejects days=%s with 400', async (days) => {
    expectApiError(
      await bff(`/api/rwa/assets/${RWA.xstock}/chart?days=${days}`),
      400,
      'BAD_REQUEST',
    );
  });

  it('maps an unknown RWA to 404', async () => {
    expectApiError(await bff(`/api/rwa/assets/${RWA.unknown}/chart?days=2`), 404, 'NOT_FOUND');
  });
});
