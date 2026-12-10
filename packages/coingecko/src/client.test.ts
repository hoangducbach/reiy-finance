import { describe, expect, it, vi } from 'vitest';
import type { Cache } from '@reiy/cache';
import { cacheKeys } from '@reiy/cache';
import { UpstreamError } from '@reiy/core';
import {
  COINGECKO_TTL,
  CoinGeckoInputError,
  buildCacheKey,
  createCoinGeckoClient,
  marketChartTtl,
} from './index.js';
import type { CoinGeckoClientOptions } from './index.js';

const BASE_URL = 'https://pro-api.coingecko.com/api/v3';
const API_KEY = 'CG-secret-test-key';
const MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const WALLET = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
const FORBIDDEN_PARAMS = ['vs_currency', 'include_non_tokenized', 'include_exchange_logo'];

/** Distinct base58-looking 44-char addresses for chunking tests. */
function fakeMint(i: number): string {
  return `Mint${'x'.repeat(36)}${String(i).padStart(4, '9').replace(/0/g, 'z')}`;
}

class FakeCache implements Cache {
  readonly store = new Map<string, { value: unknown; ttl: number }>();

  async get<T>(key: string): Promise<T | null> {
    const entry = this.store.get(key);
    return entry ? (entry.value as T) : null;
  }

  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    this.store.set(key, { value, ttl: ttlSeconds });
  }

  async del(...keys: string[]): Promise<void> {
    for (const key of keys) this.store.delete(key);
  }

  ttlOf(key: string): number | undefined {
    return this.store.get(key)?.ttl;
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function setup(
  respond: (url: URL) => Response | Promise<Response> = () => jsonResponse({}),
  overrides: Partial<CoinGeckoClientOptions> = {},
) {
  const cache = new FakeCache();
  const fetchMock = vi.fn(async (input: string | URL | Request, _init?: RequestInit) =>
    respond(new URL(String(input))),
  );
  const client = createCoinGeckoClient({
    apiKey: API_KEY,
    keyType: 'pro',
    baseUrl: BASE_URL,
    cache,
    fetch: fetchMock as unknown as typeof fetch,
    ...overrides,
  });
  const call = (index = 0) => {
    const args = fetchMock.mock.calls[index];
    if (!args) throw new Error(`fetch call ${index} not made`);
    const url = new URL(String(args[0]));
    const headers = new Headers(args[1]?.headers);
    return { url, headers, params: Object.fromEntries(url.searchParams) };
  };
  return { cache, fetchMock, client, call };
}

function pricesFor(url: URL) {
  const addresses = decodeURIComponent(url.pathname.split('/').pop() ?? '').split(',');
  return jsonResponse({
    data: {
      id: 'x',
      type: 'simple_token_price',
      attributes: {
        token_prices: Object.fromEntries(addresses.map((a) => [a, '1.5'])),
        total_reserve_in_usd: Object.fromEntries(addresses.map((a) => [a, '1000'])),
      },
    },
  });
}

describe('createCoinGeckoClient: auth header', () => {
  it('sends x-cg-pro-api-key for pro keys', async () => {
    const { client, call } = setup(() => jsonResponse([]));
    await client.rwaList();
    expect(call().headers.get('x-cg-pro-api-key')).toBe(API_KEY);
    expect(call().headers.get('x-cg-demo-api-key')).toBeNull();
  });

  it('sends x-cg-demo-api-key for demo keys', async () => {
    const { client, call } = setup(() => jsonResponse([]), {
      keyType: 'demo',
      baseUrl: 'https://api.coingecko.com/api/v3/',
    });
    await client.rwaList();
    expect(call().headers.get('x-cg-demo-api-key')).toBe(API_KEY);
    expect(call().headers.get('x-cg-pro-api-key')).toBeNull();
    expect(call().url.origin + call().url.pathname).toBe(
      'https://api.coingecko.com/api/v3/rwas/list',
    );
  });

  it('never puts the API key in the URL', async () => {
    const { client, call } = setup(() => jsonResponse([]));
    await client.rwaMarkets();
    expect(call().url.toString()).not.toContain(API_KEY);
  });

  it('rejects missing options', () => {
    const cache = new FakeCache();
    expect(() =>
      createCoinGeckoClient({ apiKey: '', keyType: 'pro', baseUrl: BASE_URL, cache }),
    ).toThrow(CoinGeckoInputError);
    expect(() =>
      createCoinGeckoClient({
        apiKey: API_KEY,
        keyType: 'free' as 'pro',
        baseUrl: BASE_URL,
        cache,
      }),
    ).toThrow(CoinGeckoInputError);
  });
});

describe('RWA endpoints', () => {
  it('rwaList calls /rwas/list with asset_type only', async () => {
    const { client, call, cache } = setup(() => jsonResponse([]));
    await client.rwaList({ asset_type: 'stock' });
    expect(call().url.pathname).toBe('/api/v3/rwas/list');
    expect(call().params).toEqual({ asset_type: 'stock' });
    expect(cache.ttlOf('cg:/rwas/list?asset_type=stock')).toBe(900);
  });

  it('rwaMarkets defaults per_page to 250 and sends no forbidden params', async () => {
    const { client, call, cache } = setup(() => jsonResponse([]));
    await client.rwaMarkets({ issuer: 'xstocks', order: 'volume_desc' });
    expect(call().url.pathname).toBe('/api/v3/rwas/markets');
    expect(call().params).toEqual({ issuer: 'xstocks', order: 'volume_desc', per_page: '250' });
    for (const name of FORBIDDEN_PARAMS) expect(call().params).not.toHaveProperty(name);
    expect(cache.ttlOf('cg:/rwas/markets?issuer=xstocks&order=volume_desc&per_page=250')).toBe(60);
  });

  it('rwaMarkets drops params the API does not support', async () => {
    const { client, call } = setup(() => jsonResponse([]));
    await client.rwaMarkets({
      vs_currency: 'usd',
      include_non_tokenized: false,
    } as unknown as Parameters<typeof client.rwaMarkets>[0]);
    for (const name of FORBIDDEN_PARAMS) expect(call().params).not.toHaveProperty(name);
  });

  it('rwaDetail requests tokens, tokenized and perps market data by default', async () => {
    const { client, call, cache } = setup(() => jsonResponse({ id: 'nvidia' }));
    await client.rwaDetail('nvidia');
    expect(call().url.pathname).toBe('/api/v3/rwas/nvidia');
    expect(call().params).toEqual({
      tokens: 'true',
      tokenized_market_data: 'true',
      perps_market_data: 'true',
    });
    expect(
      cache.ttlOf('cg:/rwas/nvidia?perps_market_data=true&tokenized_market_data=true&tokens=true'),
    ).toBe(60);
  });

  it('rwaDetail lets callers override defaults and encodes the id', async () => {
    const { client, call } = setup(() => jsonResponse({}));
    await client.rwaDetail('a/b', { perps_market_data: false, sparkline: true });
    expect(call().url.pathname).toBe('/api/v3/rwas/a%2Fb');
    expect(call().params).toMatchObject({ perps_market_data: 'false', sparkline: 'true' });
  });

  it('rwaTickers defaults depth=true and order=volume_desc without include_exchange_logo', async () => {
    const { client, call, cache } = setup(() => jsonResponse({ name: 'NVIDIA', tickers: [] }));
    await client.rwaTickers('nvidia', { dex_pair_format: 'symbol' });
    expect(call().url.pathname).toBe('/api/v3/rwas/nvidia/tickers');
    expect(call().params).toEqual({
      depth: 'true',
      order: 'volume_desc',
      dex_pair_format: 'symbol',
    });
    for (const name of FORBIDDEN_PARAMS) expect(call().params).not.toHaveProperty(name);
    expect(
      cache.ttlOf('cg:/rwas/nvidia/tickers?depth=true&dex_pair_format=symbol&order=volume_desc'),
    ).toBe(60);
  });

  it('rwaMarketChart uses 60s TTL for days=1 and 900s otherwise, without vs_currency', async () => {
    const chart = { tokenized_prices: [], tokenized_market_caps: [], tokenized_total_volumes: [] };
    const { client, call, cache } = setup(() => jsonResponse(chart));
    await client.rwaMarketChart('nvidia', { days: 1 });
    await client.rwaMarketChart('nvidia', { days: 7, interval: 'hourly' });
    await client.rwaMarketChart('nvidia', { days: 'max' });
    expect(call(0).url.pathname).toBe('/api/v3/rwas/nvidia/market_chart');
    expect(call(0).params).toEqual({ days: '1' });
    expect(call(1).params).toEqual({ days: '7', interval: 'hourly' });
    for (const name of FORBIDDEN_PARAMS) expect(call(1).params).not.toHaveProperty(name);
    expect(cache.ttlOf('cg:/rwas/nvidia/market_chart?days=1')).toBe(60);
    expect(cache.ttlOf('cg:/rwas/nvidia/market_chart?days=7&interval=hourly')).toBe(900);
    expect(cache.ttlOf('cg:/rwas/nvidia/market_chart?days=max')).toBe(900);
  });

  it('rwaMarketChart rejects invalid days without calling fetch', async () => {
    const { client, fetchMock } = setup();
    await expect(client.rwaMarketChart('nvidia', { days: 0 })).rejects.toBeInstanceOf(
      CoinGeckoInputError,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rwaIssuersList calls /rwas/issuers/list with the list TTL', async () => {
    const { client, call, cache } = setup(() => jsonResponse([{ id: 'xstocks', name: 'xStocks' }]));
    const issuers = await client.rwaIssuersList();
    expect(call().url.pathname).toBe('/api/v3/rwas/issuers/list');
    expect(call().url.search).toBe('');
    expect(issuers).toEqual([{ id: 'xstocks', name: 'xStocks' }]);
    expect(cache.ttlOf('cg:/rwas/issuers/list')).toBe(COINGECKO_TTL.rwaIssuersList);
  });

  it('rwaIssuer calls /rwas/issuers/{id}', async () => {
    const { client, call } = setup(() => jsonResponse({ id: 'xstocks' }));
    await client.rwaIssuer('xstocks');
    expect(call().url.pathname).toBe('/api/v3/rwas/issuers/xstocks');
  });

  it('rejects an empty RWA id', async () => {
    const { client, fetchMock } = setup();
    await expect(client.rwaDetail('  ')).rejects.toBeInstanceOf(CoinGeckoInputError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('onchain endpoints', () => {
  it('onchainTokenPrices calls the Solana token_price endpoint with total reserve', async () => {
    const { client, call, cache } = setup(pricesFor);
    const result = await client.onchainTokenPrices([MINT]);
    expect(call().url.pathname).toBe(`/api/v3/onchain/simple/networks/solana/token_price/${MINT}`);
    expect(call().params).toEqual({ include_total_reserve_in_usd: 'true' });
    expect(result).toEqual({
      token_prices: { [MINT]: '1.5' },
      total_reserve_in_usd: { [MINT]: '1000' },
    });
    expect(
      cache.ttlOf(
        `cg:/onchain/simple/networks/solana/token_price/${MINT}?include_total_reserve_in_usd=true`,
      ),
    ).toBe(15);
  });

  it('onchainTokenPrices splits more than 30 addresses into chunks and merges them', async () => {
    const { client, fetchMock } = setup(pricesFor);
    const mints = Array.from({ length: 65 }, (_, i) => fakeMint(i + 1));
    const result = await client.onchainTokenPrices([...mints, mints[0] as string]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const sizes = fetchMock.mock.calls.map(
      ([input]) => new URL(String(input)).pathname.split('/').pop()?.split(',').length,
    );
    expect(sizes).toEqual([30, 30, 5]);
    expect(Object.keys(result.token_prices)).toHaveLength(65);
    expect(Object.keys(result.total_reserve_in_usd)).toHaveLength(65);
  });

  it('onchainTokenPrices returns empty maps for no addresses without fetching', async () => {
    const { client, fetchMock } = setup();
    await expect(client.onchainTokenPrices([])).resolves.toEqual({
      token_prices: {},
      total_reserve_in_usd: {},
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('onchainTokenPrices rejects invalid addresses before fetching', async () => {
    const { client, fetchMock } = setup(pricesFor);
    await expect(client.onchainTokenPrices([MINT, '0xdeadbeef'])).rejects.toBeInstanceOf(
      CoinGeckoInputError,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('onchainTokenInfo calls the Solana info endpoint with a 300s TTL', async () => {
    const { client, call, cache } = setup(() => jsonResponse({ data: {} }));
    await client.onchainTokenInfo(MINT);
    expect(call().url.pathname).toBe(`/api/v3/onchain/networks/solana/tokens/${MINT}/info`);
    expect(call().params).toEqual({});
    expect(cache.ttlOf(`cg:/onchain/networks/solana/tokens/${MINT}/info`)).toBe(300);
  });

  it('onchainTopHolders asks for 40 holders on Solana with a 600s TTL', async () => {
    const { client, call, cache } = setup(() => jsonResponse({ data: {} }));
    await client.onchainTopHolders(MINT);
    expect(call().url.pathname).toBe(`/api/v3/onchain/networks/solana/tokens/${MINT}/top_holders`);
    expect(call().params).toEqual({ holders: '40' });
    expect(cache.ttlOf(`cg:/onchain/networks/solana/tokens/${MINT}/top_holders?holders=40`)).toBe(
      600,
    );
  });
});

describe('onchain history endpoints', () => {
  it('onchainTokenPools calls the Solana token pools endpoint with a 3600s TTL', async () => {
    const { client, call, cache } = setup(() => jsonResponse({ data: [] }));
    await client.onchainTokenPools(MINT);
    expect(call().url.pathname).toBe(`/api/v3/onchain/networks/solana/tokens/${MINT}/pools`);
    expect(call().params).toEqual({});
    expect(cache.ttlOf(`cg:/onchain/networks/solana/tokens/${MINT}/pools`)).toBe(3600);
  });

  it('onchainPoolOhlcv asks for daily USD candles of one token with a 3600s TTL', async () => {
    const { client, call, cache } = setup(() =>
      jsonResponse({ data: { id: 'x', type: 'ohlcv', attributes: { ohlcv_list: [] } } }),
    );
    await client.onchainPoolOhlcv(WALLET, {
      timeframe: 'day',
      token: MINT,
      currency: 'usd',
      limit: 40,
    });
    expect(call().url.pathname).toBe(`/api/v3/onchain/networks/solana/pools/${WALLET}/ohlcv/day`);
    expect(call().params).toEqual({ token: MINT, currency: 'usd', limit: '40' });
    expect(
      cache.ttlOf(
        `cg:/onchain/networks/solana/pools/${WALLET}/ohlcv/day?currency=usd&limit=40&token=${MINT}`,
      ),
    ).toBe(3600);
  });

  it('rejects bad pool addresses and limits before any request', async () => {
    const { client, fetchMock } = setup(() => jsonResponse({}));
    await expect(client.onchainPoolOhlcv('nope', { timeframe: 'day' })).rejects.toThrow(
      CoinGeckoInputError,
    );
    await expect(
      client.onchainPoolOhlcv(WALLET, { timeframe: 'day', limit: 1001 }),
    ).rejects.toThrow(CoinGeckoInputError);
    await expect(client.onchainTokenPools('nope')).rejects.toThrow(CoinGeckoInputError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('wallet endpoints', () => {
  it('walletBalances sends networks=solana and caches under cacheKeys.walletBalances', async () => {
    const { client, call, cache } = setup(() => jsonResponse({ data: {} }));
    await client.walletBalances(WALLET);
    expect(call().url.pathname).toBe(`/api/v3/onchain/wallets/${WALLET}/balances`);
    expect(call().url.searchParams.getAll('networks')).toEqual(['solana']);
    expect(call().params).toEqual({ networks: 'solana', per_page: '100' });
    expect(cache.ttlOf(cacheKeys.walletBalances(WALLET))).toBe(30);
  });

  it('walletPnl sends networks=solana and caches under cacheKeys.walletPnl', async () => {
    const { client, call, cache } = setup(() => jsonResponse({ data: {} }));
    await client.walletPnl(WALLET);
    expect(call().url.pathname).toBe(`/api/v3/onchain/wallets/${WALLET}/pnl`);
    expect(call().params).toEqual({ networks: 'solana' });
    expect(cache.ttlOf(cacheKeys.walletPnl(WALLET))).toBe(60);
  });

  it('wallet methods ignore any extra argument that tries to change the network', async () => {
    const { client, call } = setup(() => jsonResponse({ data: {} }));
    const untyped = client as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
    await untyped.walletBalances?.(WALLET, { networks: 'eth,solana' });
    await untyped.walletPnl?.(WALLET, { networks: 'eth' });
    expect(call(0).params.networks).toBe('solana');
    expect(call(1).params.networks).toBe('solana');
  });

  it('a deleted wallet key forces a refetch (swap flow invalidation)', async () => {
    const { client, cache, fetchMock } = setup(() => jsonResponse({ data: {} }));
    await client.walletBalances(WALLET);
    await client.walletBalances(WALLET);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await cache.del(cacheKeys.walletBalances(WALLET));
    await client.walletBalances(WALLET);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('rejects an invalid wallet address before fetching', async () => {
    const { client, fetchMock } = setup();
    await expect(client.walletBalances('')).rejects.toBeInstanceOf(CoinGeckoInputError);
    await expect(client.walletPnl('not a wallet!')).rejects.toBeInstanceOf(CoinGeckoInputError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('caching', () => {
  it('serves a cache hit without calling fetch', async () => {
    const { client, cache, fetchMock } = setup();
    await cache.set('cg:/rwas/list', [{ id: 'nvidia' }], 900);
    await expect(client.rwaList()).resolves.toEqual([{ id: 'nvidia' }]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('builds the same key regardless of param order', () => {
    expect(buildCacheKey('/rwas/markets', { b: 2, a: 'x', c: undefined })).toBe(
      'cg:/rwas/markets?a=x&b=2',
    );
    expect(buildCacheKey('/rwas/markets', { a: 'x', b: 2 })).toBe('cg:/rwas/markets?a=x&b=2');
  });

  it('exposes the spec TTLs', () => {
    expect(marketChartTtl(1)).toBe(60);
    expect(marketChartTtl(30)).toBe(900);
    expect(COINGECKO_TTL).toMatchObject({
      rwaList: 900,
      rwaMarkets: 60,
      rwaDetail: 60,
      rwaTickers: 60,
      tokenPrice: 15,
      tokenInfo: 300,
      topHolders: 600,
      walletBalances: 30,
      walletPnl: 60,
    });
  });
});

describe('error mapping', () => {
  it('maps non-2xx responses to UpstreamError with a short body excerpt', async () => {
    const longBody = JSON.stringify({ error: 'x'.repeat(1000) });
    const { client } = setup(() => new Response(longBody, { status: 429 }));
    const error = await client.rwaList().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UpstreamError);
    const upstream = error as UpstreamError;
    expect(upstream.service).toBe('coingecko');
    expect(upstream.status).toBe(429);
    expect(upstream.message).toContain('HTTP 429');
    expect(upstream.message.length).toBeLessThan(320);
  });

  it('redacts the API key if the upstream body echoes it', async () => {
    const { client } = setup(
      () => new Response(`{"error":"invalid key ${API_KEY}"}`, { status: 401 }),
    );
    const error = (await client.rwaList().catch((e: unknown) => e)) as UpstreamError;
    expect(error.status).toBe(401);
    expect(error.message).not.toContain(API_KEY);
    expect(error.message).toContain('[redacted]');
  });

  it('wraps network failures in UpstreamError with a null status', async () => {
    const { client } = setup(() => {
      throw new TypeError('fetch failed');
    });
    const error = (await client.walletPnl(WALLET).catch((e: unknown) => e)) as UpstreamError;
    expect(error).toBeInstanceOf(UpstreamError);
    expect(error.status).toBeNull();
    expect(error.message).toContain('fetch failed');
    expect(error.cause).toBeInstanceOf(TypeError);
  });

  it('maps an invalid JSON body to UpstreamError', async () => {
    const { client } = setup(() => new Response('<html>oops</html>', { status: 200 }));
    await expect(client.rwaList()).rejects.toBeInstanceOf(UpstreamError);
  });

  it('does not cache failed responses', async () => {
    const { client, cache } = setup(() => new Response('down', { status: 503 }));
    await expect(client.rwaList()).rejects.toBeInstanceOf(UpstreamError);
    expect(cache.store.size).toBe(0);
  });
});
