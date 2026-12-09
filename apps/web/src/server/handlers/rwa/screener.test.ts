import type { RwaMarketItem } from '@reiy/coingecko';
import { UpstreamError } from '@reiy/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { withErrorHandling } from '@/server/http';
import { handleScreener } from './screener';
import { fakeCoinGecko, get, readJson } from './testing';

const ITEM: RwaMarketItem = {
  id: 'nvidia',
  asset_type: 'stock',
  image: 'https://example.com/nvda.png',
  name: 'NVIDIA',
  symbol: 'NVDA',
  tokenized_market_data: { current_price: 180 },
};

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

function setup() {
  const coingecko = fakeCoinGecko();
  coingecko.rwaMarkets.mockResolvedValue([ITEM]);
  const call = withErrorHandling((request: Request) => handleScreener(request, { coingecko }));
  return { coingecko, call };
}

describe('handleScreener', () => {
  it('returns markets with per_page 250 by default and a 60 s shared cache', async () => {
    const { coingecko, call } = setup();
    const response = await call(get('/api/rwa/screener'));

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe(
      'public, s-maxage=60, stale-while-revalidate=60',
    );
    expect(await readJson(response)).toEqual({ data: [ITEM] });
    expect(coingecko.rwaMarkets).toHaveBeenCalledWith({ per_page: 250 });
  });

  it('forwards every supported filter, parsed', async () => {
    const { coingecko, call } = setup();
    const response = await call(
      get(
        '/api/rwa/screener?asset_type=etf&issuer=xstocks&order=volume_desc&page=3&per_page=50&foo=bar',
      ),
    );

    expect(response.status).toBe(200);
    expect(coingecko.rwaMarkets).toHaveBeenCalledWith({
      asset_type: 'etf',
      issuer: 'xstocks',
      order: 'volume_desc',
      page: 3,
      per_page: 50,
    });
  });

  it('accepts per_page at both bounds', async () => {
    const { coingecko, call } = setup();
    expect((await call(get('/api/rwa/screener?per_page=1'))).status).toBe(200);
    expect((await call(get('/api/rwa/screener?per_page=250'))).status).toBe(200);
    expect(coingecko.rwaMarkets).toHaveBeenNthCalledWith(1, { per_page: 1 });
    expect(coingecko.rwaMarkets).toHaveBeenNthCalledWith(2, { per_page: 250 });
  });

  it.each([
    ['asset_type=bond', 'asset_type'],
    ['asset_type=', 'asset_type'],
    ['order=price_desc', 'order'],
    ['issuer=x%20stocks', 'issuer'],
    ['issuer=', 'issuer'],
    ['page=0', 'page'],
    ['page=-1', 'page'],
    ['page=1.5', 'page'],
    ['page=abc', 'page'],
    ['per_page=0', 'per_page'],
    ['per_page=251', 'per_page'],
    ['per_page=ten', 'per_page'],
  ])('rejects %s with 400', async (query, path) => {
    const { coingecko, call } = setup();
    const response = await call(get(`/api/rwa/screener?${query}`));

    expect(response.status).toBe(400);
    const body = await readJson(response);
    expect(body.error?.code).toBe('BAD_REQUEST');
    expect(body.error?.details?.map((issue) => issue.path)).toContain(path);
    expect(coingecko.rwaMarkets).not.toHaveBeenCalled();
  });

  it('maps an upstream rate limit to 429 without attribution', async () => {
    const { coingecko, call } = setup();
    coingecko.rwaMarkets.mockRejectedValue(new UpstreamError('coingecko', 429, 'slow down'));
    const response = await call(get('/api/rwa/screener'));

    expect(response.status).toBe(429);
    const body = await readJson(response);
    expect(body.error?.code).toBe('RATE_LIMITED');
    expect(body.attribution).toBeUndefined();
  });

  it('maps an upstream 500 to 502', async () => {
    const { coingecko, call } = setup();
    coingecko.rwaMarkets.mockRejectedValue(new UpstreamError('coingecko', 500, 'boom'));
    const response = await call(get('/api/rwa/screener'));

    expect(response.status).toBe(502);
    expect((await readJson(response)).error?.code).toBe('UPSTREAM_ERROR');
  });
});
