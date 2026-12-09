import type { RwaDetail, RwaMarketChart, RwaTickersResponse } from '@reiy/coingecko';
import { CoinGeckoInputError } from '@reiy/coingecko';
import { UpstreamError } from '@reiy/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { withErrorHandling } from '@/server/http';
import { handleAssetChart, handleAssetDetail, handleAssetTickers } from './assets';
import { MINT, fakeCoinGecko, get, readJson } from './testing';

const DETAIL: RwaDetail = {
  id: 'nvidia',
  asset_type: 'stock',
  image: { large: 'https://example.com/nvda.png' },
  last_updated: '2026-12-09T00:00:00Z',
  name: 'NVIDIA',
  symbol: 'NVDA',
  web_slug: 'nvidia',
  tokens: [
    { id: 'nvidia-xstock', symbol: 'NVDAx', platforms: { solana: MINT } },
    { id: 'nvidia-ondo', symbol: 'NVDAon', platforms: { ethereum: '0xabc' } },
  ],
};

const TICKERS: RwaTickersResponse = { name: 'NVIDIA', tickers: [] };

const CHART: RwaMarketChart = {
  tokenized_prices: [[1, 2]],
  tokenized_market_caps: [[1, 3]],
  tokenized_total_volumes: [[1, 4]],
};

function setup() {
  const coingecko = fakeCoinGecko();
  coingecko.rwaDetail.mockResolvedValue(DETAIL);
  coingecko.rwaTickers.mockResolvedValue(TICKERS);
  coingecko.rwaMarketChart.mockResolvedValue(CHART);
  const deps = { coingecko };
  return {
    coingecko,
    detail: withErrorHandling((request: Request, params: { id: string }) =>
      handleAssetDetail(request, params, deps),
    ),
    tickers: withErrorHandling((request: Request, params: { id: string }) =>
      handleAssetTickers(request, params, deps),
    ),
    chart: withErrorHandling((request: Request, params: { id: string }) =>
      handleAssetChart(request, params, deps),
    ),
  };
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('handleAssetDetail', () => {
  it('returns the detail plus the tokens that have a Solana mint', async () => {
    const { coingecko, detail } = setup();
    const response = await detail(get('/api/rwa/assets/nvidia'), { id: 'nvidia' });

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe(
      'public, s-maxage=60, stale-while-revalidate=60',
    );
    expect(await readJson(response)).toEqual({
      data: {
        ...DETAIL,
        solanaTokens: [{ ...DETAIL.tokens?.[0], solanaMint: MINT }],
      },
    });
    expect(coingecko.rwaDetail).toHaveBeenCalledWith('nvidia');
  });

  it('returns an empty solanaTokens list when the asset has no tokens', async () => {
    const { coingecko, detail } = setup();
    coingecko.rwaDetail.mockResolvedValue({ ...DETAIL, tokens: undefined });
    const body = await readJson(await detail(get('/api/rwa/assets/nvidia'), { id: 'nvidia' }));

    expect(body.data).toMatchObject({ id: 'nvidia', solanaTokens: [] });
  });

  it.each(['', 'nvidia corp', '../secrets', '-nvidia', 'a'.repeat(201)])(
    'rejects id %j with 400',
    async (id) => {
      const { coingecko, detail } = setup();
      const response = await detail(get('/api/rwa/assets/x'), { id });

      expect(response.status).toBe(400);
      expect((await readJson(response)).error?.details?.[0]?.path).toBe('id');
      expect(coingecko.rwaDetail).not.toHaveBeenCalled();
    },
  );

  it('maps an upstream 404 to 404 NOT_FOUND', async () => {
    const { coingecko, detail } = setup();
    coingecko.rwaDetail.mockRejectedValue(new UpstreamError('coingecko', 404, 'not found'));
    const response = await detail(get('/api/rwa/assets/unknown'), { id: 'unknown' });

    expect(response.status).toBe(404);
    expect((await readJson(response)).error?.code).toBe('NOT_FOUND');
  });

  it('maps a CoinGeckoInputError to 400', async () => {
    const { coingecko, detail } = setup();
    coingecko.rwaDetail.mockRejectedValue(new CoinGeckoInputError('Invalid RWA id'));
    const response = await detail(get('/api/rwa/assets/nvidia'), { id: 'nvidia' });

    expect(response.status).toBe(400);
  });
});

describe('handleAssetTickers', () => {
  it('always asks for depth and returns the tickers', async () => {
    const { coingecko, tickers } = setup();
    const response = await tickers(get('/api/rwa/assets/nvidia/tickers'), { id: 'nvidia' });

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe(
      'public, s-maxage=60, stale-while-revalidate=60',
    );
    expect(await readJson(response)).toEqual({ data: TICKERS });
    expect(coingecko.rwaTickers).toHaveBeenCalledWith('nvidia', { depth: true });
  });

  it('forwards filters and ignores a client depth=false', async () => {
    const { coingecko, tickers } = setup();
    const response = await tickers(
      get(
        '/api/rwa/assets/nvidia/tickers?order=last_traded_at_desc&issuer_ids=xstocks,ondo&exchange_ids=raydium&page=2&depth=false',
      ),
      { id: 'nvidia' },
    );

    expect(response.status).toBe(200);
    expect(coingecko.rwaTickers).toHaveBeenCalledWith('nvidia', {
      order: 'last_traded_at_desc',
      issuer_ids: 'xstocks,ondo',
      exchange_ids: 'raydium',
      page: 2,
      depth: true,
    });
  });

  it.each([
    ['order=trust_score_desc', 'order'],
    ['issuer_ids=xstocks,,ondo', 'issuer_ids'],
    ['issuer_ids=', 'issuer_ids'],
    ['exchange_ids=a%20b', 'exchange_ids'],
    ['page=0', 'page'],
    ['page=x', 'page'],
  ])('rejects %s with 400', async (query, path) => {
    const { coingecko, tickers } = setup();
    const response = await tickers(get(`/api/rwa/assets/nvidia/tickers?${query}`), {
      id: 'nvidia',
    });

    expect(response.status).toBe(400);
    expect((await readJson(response)).error?.details?.map((issue) => issue.path)).toContain(path);
    expect(coingecko.rwaTickers).not.toHaveBeenCalled();
  });

  it('rejects an invalid id with 400', async () => {
    const { tickers } = setup();
    const response = await tickers(get('/api/rwa/assets/x/tickers'), { id: 'a b' });
    expect(response.status).toBe(400);
  });

  it('maps an upstream 404 to 404', async () => {
    const { coingecko, tickers } = setup();
    coingecko.rwaTickers.mockRejectedValue(new UpstreamError('coingecko', 404, 'not found'));
    const response = await tickers(get('/api/rwa/assets/nope/tickers'), { id: 'nope' });
    expect(response.status).toBe(404);
  });
});

describe('handleAssetChart', () => {
  it('defaults to days=1 with a 60 s cache', async () => {
    const { coingecko, chart } = setup();
    const response = await chart(get('/api/rwa/assets/nvidia/chart'), { id: 'nvidia' });

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe(
      'public, s-maxage=60, stale-while-revalidate=60',
    );
    expect(await readJson(response)).toEqual({ data: CHART });
    expect(coingecko.rwaMarketChart).toHaveBeenCalledWith('nvidia', { days: 1 });
  });

  it.each([
    ['days=1', { days: 1 }, 60],
    ['days=2', { days: 2 }, 900],
    ['days=365', { days: 365 }, 900],
    ['days=max', { days: 'max' }, 900],
    ['days=7&interval=daily', { days: 7, interval: 'daily' }, 900],
    ['days=1&interval=5m', { days: 1, interval: '5m' }, 60],
    ['interval=hourly', { days: 1, interval: 'hourly' }, 60],
  ])('accepts %s', async (query, expected, ttl) => {
    const { coingecko, chart } = setup();
    const response = await chart(get(`/api/rwa/assets/nvidia/chart?${query}`), { id: 'nvidia' });

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe(
      `public, s-maxage=${ttl}, stale-while-revalidate=${ttl}`,
    );
    expect(coingecko.rwaMarketChart).toHaveBeenCalledWith('nvidia', expected);
  });

  it.each([
    ['days=0', 'days'],
    ['days=366', 'days'],
    ['days=-1', 'days'],
    ['days=1.5', 'days'],
    ['days=MAX', 'days'],
    ['days=', 'days'],
    ['interval=minutely', 'interval'],
    ['interval=', 'interval'],
  ])('rejects %s with 400', async (query, path) => {
    const { coingecko, chart } = setup();
    const response = await chart(get(`/api/rwa/assets/nvidia/chart?${query}`), { id: 'nvidia' });

    expect(response.status).toBe(400);
    expect((await readJson(response)).error?.details?.map((issue) => issue.path)).toContain(path);
    expect(coingecko.rwaMarketChart).not.toHaveBeenCalled();
  });

  it('maps an upstream 404 to 404', async () => {
    const { coingecko, chart } = setup();
    coingecko.rwaMarketChart.mockRejectedValue(new UpstreamError('coingecko', 404, 'not found'));
    const response = await chart(get('/api/rwa/assets/nope/chart'), { id: 'nope' });
    expect(response.status).toBe(404);
  });
});
