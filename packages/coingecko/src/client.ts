import { getOrSet, cacheKeys } from '@reiy/cache';
import type { Cache } from '@reiy/cache';
import { UpstreamError } from '@reiy/core';
import { CoinGeckoInputError, SOLANA_NETWORK, assertId, assertSolanaAddress } from './helpers.js';
import type {
  OnchainPoolOhlcvParams,
  OnchainPoolOhlcvResponse,
  OnchainTokenInfoResponse,
  OnchainTokenPoolsResponse,
  OnchainTokenPriceResponse,
  OnchainTokenPrices,
  OnchainTopHoldersParams,
  OnchainTopHoldersResponse,
  RwaDetail,
  RwaDetailParams,
  RwaIssuer,
  RwaIssuerListItem,
  RwaListItem,
  RwaListParams,
  RwaMarketChart,
  RwaMarketChartParams,
  RwaMarketItem,
  RwaMarketsParams,
  RwaTickersParams,
  RwaTickersResponse,
  WalletBalancesResponse,
  WalletPnlResponse,
} from './types.js';

export type CoinGeckoKeyType = 'pro' | 'demo';

export interface CoinGeckoClientOptions {
  apiKey: string;
  keyType: CoinGeckoKeyType;
  /** For example `https://pro-api.coingecko.com/api/v3`. */
  baseUrl: string;
  cache: Cache;
  fetch?: typeof fetch;
  /** Per-request timeout. Default 10 000 ms. */
  timeoutMs?: number;
}

/** Redis TTLs in seconds (spec §3.1 and §3.2). */
export const COINGECKO_TTL = {
  rwaList: 900,
  rwaMarkets: 60,
  rwaDetail: 60,
  rwaTickers: 60,
  /** market_chart with `days=1`. */
  rwaMarketChartIntraday: 60,
  /** market_chart with `days > 1` or `max`. */
  rwaMarketChart: 900,
  /** Not in the spec; the issuer catalog changes rarely, like /rwas/list. */
  rwaIssuersList: 900,
  /** Not in the spec; issuer aggregates change slowly. */
  rwaIssuer: 300,
  tokenPrice: 15,
  tokenInfo: 300,
  topHolders: 600,
  /** Not in the spec; a token's pool ranking changes slowly. */
  tokenPools: 3600,
  /** Daily candles (spec §8.6): a new one completes once a day, at 00:00 UTC. */
  poolOhlcvDay: 3600,
  walletBalances: 30,
  walletPnl: 60,
} as const;

/** Addresses per token_price request (spec §3.2). */
export const TOKEN_PRICE_CHUNK_SIZE = 30;

/** Solana returns at most 40 top holders (spec §3.2). */
export const SOLANA_TOP_HOLDERS_MAX = 40;

/** Holdings per wallet balances page; 100 is the API maximum. */
export const WALLET_BALANCES_PER_PAGE = 100;

const AUTH_HEADER: Record<CoinGeckoKeyType, string> = {
  pro: 'x-cg-pro-api-key',
  demo: 'x-cg-demo-api-key',
};

const SERVICE = 'coingecko';
const BODY_EXCERPT_LENGTH = 200;
const DEFAULT_TIMEOUT_MS = 10_000;

type QueryValue = string | number | boolean | undefined;
type Query = Record<string, QueryValue>;

export interface CoinGeckoClient {
  rwaList(params?: RwaListParams): Promise<RwaListItem[]>;
  rwaMarkets(params?: RwaMarketsParams): Promise<RwaMarketItem[]>;
  rwaDetail(id: string, params?: RwaDetailParams): Promise<RwaDetail>;
  rwaTickers(id: string, params?: RwaTickersParams): Promise<RwaTickersResponse>;
  rwaMarketChart(id: string, params: RwaMarketChartParams): Promise<RwaMarketChart>;
  rwaIssuersList(): Promise<RwaIssuerListItem[]>;
  rwaIssuer(id: string): Promise<RwaIssuer>;
  onchainTokenPrices(addresses: readonly string[]): Promise<OnchainTokenPrices>;
  onchainTokenInfo(address: string): Promise<OnchainTokenInfoResponse>;
  onchainTopHolders(
    address: string,
    params?: OnchainTopHoldersParams,
  ): Promise<OnchainTopHoldersResponse>;
  /** Top pools of a Solana token (`/onchain/networks/solana/tokens/{address}/pools`). */
  onchainTokenPools(address: string): Promise<OnchainTokenPoolsResponse>;
  /** Candles of a Solana pool (`/onchain/networks/solana/pools/{pool}/ohlcv/{timeframe}`). */
  onchainPoolOhlcv(
    poolAddress: string,
    params: OnchainPoolOhlcvParams,
  ): Promise<OnchainPoolOhlcvResponse>;
  walletBalances(address: string): Promise<WalletBalancesResponse>;
  walletPnl(address: string): Promise<WalletPnlResponse>;
}

/** Cache TTL for a market_chart request: 60 s for one day, 900 s otherwise. */
export function marketChartTtl(days: RwaMarketChartParams['days']): number {
  return days === 1 ? COINGECKO_TTL.rwaMarketChartIntraday : COINGECKO_TTL.rwaMarketChart;
}

/** Stable cache key: `cg:` + path + params sorted by name, undefined dropped. */
export function buildCacheKey(path: string, query: Query = {}): string {
  const parts = Object.keys(query)
    .filter((name) => query[name] !== undefined)
    .sort()
    .map((name) => `${name}=${String(query[name])}`);
  return parts.length > 0 ? `cg:${path}?${parts.join('&')}` : `cg:${path}`;
}

/** Copy only the allowed keys, so callers cannot smuggle extra params. */
function pick<T extends object>(params: T | undefined, keys: readonly (keyof T & string)[]): Query {
  const query: Query = {};
  if (!params) return query;
  for (const key of keys) {
    const value = params[key];
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      query[key] = value;
    }
  }
  return query;
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

export function createCoinGeckoClient(options: CoinGeckoClientOptions): CoinGeckoClient {
  const { apiKey, keyType, cache } = options;
  if (typeof apiKey !== 'string' || apiKey.trim() === '') {
    throw new CoinGeckoInputError('CoinGecko apiKey is required');
  }
  if (keyType !== 'pro' && keyType !== 'demo') {
    throw new CoinGeckoInputError("CoinGecko keyType must be 'pro' or 'demo'");
  }
  if (typeof options.baseUrl !== 'string' || options.baseUrl.trim() === '') {
    throw new CoinGeckoInputError('CoinGecko baseUrl is required');
  }
  const baseUrl = options.baseUrl.trim().replace(/\/+$/, '');
  // Wrap the global so it is never called unbound (some runtimes reject that).
  const fetchImpl: typeof fetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  function redact(text: string): string {
    return text.split(apiKey).join('[redacted]');
  }

  function excerpt(body: string): string {
    const compact = redact(body).replace(/\s+/g, ' ').trim();
    return compact.length > BODY_EXCERPT_LENGTH
      ? `${compact.slice(0, BODY_EXCERPT_LENGTH)}...`
      : compact;
  }

  async function request<T>(path: string, query: Query): Promise<T> {
    const url = new URL(baseUrl + path);
    for (const name of Object.keys(query).sort()) {
      const value = query[name];
      if (value !== undefined) url.searchParams.set(name, String(value));
    }

    let response: Response;
    try {
      response = await fetchImpl(url.toString(), {
        method: 'GET',
        headers: { accept: 'application/json', [AUTH_HEADER[keyType]]: apiKey },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const reason = error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error';
      throw new UpstreamError(SERVICE, null, `GET ${path} network error (${redact(reason)})`, {
        cause: error,
      });
    }

    if (!response.ok) {
      let body = '';
      try {
        body = await response.text();
      } catch {
        // The status code alone is enough to report.
      }
      const detail = excerpt(body);
      throw new UpstreamError(
        SERVICE,
        response.status,
        `GET ${path} failed with HTTP ${response.status}${detail ? `: ${detail}` : ''}`,
      );
    }

    try {
      return (await response.json()) as T;
    } catch (error) {
      throw new UpstreamError(SERVICE, response.status, `GET ${path} returned invalid JSON`, {
        cause: error,
      });
    }
  }

  function cached<T>(path: string, query: Query, ttlSeconds: number, key?: string): Promise<T> {
    return getOrSet(cache, key ?? buildCacheKey(path, query), ttlSeconds, () =>
      request<T>(path, query),
    );
  }

  const rwaPath = (id: string) => `/rwas/${encodeURIComponent(assertId(id, 'RWA id'))}`;

  return {
    async rwaList(params) {
      return cached('/rwas/list', pick(params, ['asset_type']), COINGECKO_TTL.rwaList);
    },

    async rwaMarkets(params) {
      const query = pick(params, [
        'asset_type',
        'ids',
        'issuer',
        'names',
        'symbols',
        'order',
        'page',
        'per_page',
        'precision',
        'price_change_percentage',
        'sparkline',
      ]);
      // Screener default: the largest page the API allows.
      query.per_page ??= 250;
      return cached('/rwas/markets', query, COINGECKO_TTL.rwaMarkets);
    },

    async rwaDetail(id, params) {
      const query: Query = {
        tokens: true,
        tokenized_market_data: true,
        perps_market_data: true,
        ...pick(params, ['tokens', 'tokenized_market_data', 'perps_market_data', 'sparkline']),
      };
      return cached(rwaPath(id), query, COINGECKO_TTL.rwaDetail);
    },

    async rwaTickers(id, params) {
      const query: Query = {
        depth: true,
        order: 'volume_desc',
        ...pick(params, [
          'depth',
          'dex_pair_format',
          'exchange_ids',
          'issuer_ids',
          'order',
          'page',
        ]),
      };
      return cached(`${rwaPath(id)}/tickers`, query, COINGECKO_TTL.rwaTickers);
    },

    async rwaMarketChart(id, params) {
      const { days } = params;
      if (days !== 'max' && (!Number.isInteger(days) || days < 1)) {
        throw new CoinGeckoInputError("days must be a positive integer or 'max'");
      }
      const query = pick(params, ['days', 'interval', 'precision']);
      return cached(`${rwaPath(id)}/market_chart`, query, marketChartTtl(days));
    },

    async rwaIssuersList() {
      return cached('/rwas/issuers/list', {}, COINGECKO_TTL.rwaIssuersList);
    },

    async rwaIssuer(id) {
      const path = `/rwas/issuers/${encodeURIComponent(assertId(id, 'issuer id'))}`;
      return cached(path, {}, COINGECKO_TTL.rwaIssuer);
    },

    async onchainTokenPrices(addresses) {
      const unique = [
        ...new Set(addresses.map((address) => assertSolanaAddress(address, 'token address'))),
      ].sort();
      const merged: OnchainTokenPrices = { token_prices: {}, total_reserve_in_usd: {} };
      if (unique.length === 0) return merged;

      const query: Query = { include_total_reserve_in_usd: true };
      const responses = await Promise.all(
        chunk(unique, TOKEN_PRICE_CHUNK_SIZE).map((group) =>
          cached<OnchainTokenPriceResponse>(
            `/onchain/simple/networks/${SOLANA_NETWORK}/token_price/${group.join(',')}`,
            query,
            COINGECKO_TTL.tokenPrice,
          ),
        ),
      );
      for (const response of responses) {
        const attributes = response.data.attributes;
        Object.assign(merged.token_prices, attributes.token_prices);
        Object.assign(merged.total_reserve_in_usd, attributes.total_reserve_in_usd ?? {});
      }
      return merged;
    },

    async onchainTokenInfo(address) {
      const mint = assertSolanaAddress(address, 'token address');
      return cached(
        `/onchain/networks/${SOLANA_NETWORK}/tokens/${mint}/info`,
        {},
        COINGECKO_TTL.tokenInfo,
      );
    },

    async onchainTopHolders(address, params) {
      const mint = assertSolanaAddress(address, 'token address');
      const query: Query = {
        holders: SOLANA_TOP_HOLDERS_MAX,
        ...pick(params, ['holders', 'include_pnl_details']),
      };
      return cached(
        `/onchain/networks/${SOLANA_NETWORK}/tokens/${mint}/top_holders`,
        query,
        COINGECKO_TTL.topHolders,
      );
    },

    async onchainTokenPools(address) {
      const mint = assertSolanaAddress(address, 'token address');
      return cached(
        `/onchain/networks/${SOLANA_NETWORK}/tokens/${mint}/pools`,
        {},
        COINGECKO_TTL.tokenPools,
      );
    },

    async onchainPoolOhlcv(poolAddress, params) {
      const pool = assertSolanaAddress(poolAddress, 'pool address');
      if (params.timeframe !== 'day') throw new CoinGeckoInputError("timeframe must be 'day'");
      const { limit } = params;
      if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 1000)) {
        throw new CoinGeckoInputError('limit must be an integer between 1 and 1000');
      }
      const query = pick(params, ['token', 'currency', 'limit']);
      return cached(
        `/onchain/networks/${SOLANA_NETWORK}/pools/${pool}/ohlcv/${params.timeframe}`,
        query,
        COINGECKO_TTL.poolOhlcvDay,
      );
    },

    // HARD RULE (spec §3.2): wallet endpoints always query networks=solana.
    // Callers cannot pass a network, and the cache keys come from
    // @reiy/cache so the swap flow can invalidate them.
    async walletBalances(address) {
      const wallet = assertSolanaAddress(address, 'wallet address');
      return cached(
        `/onchain/wallets/${wallet}/balances`,
        { networks: SOLANA_NETWORK, per_page: WALLET_BALANCES_PER_PAGE },
        COINGECKO_TTL.walletBalances,
        cacheKeys.walletBalances(wallet),
      );
    },

    async walletPnl(address) {
      const wallet = assertSolanaAddress(address, 'wallet address');
      return cached(
        `/onchain/wallets/${wallet}/pnl`,
        { networks: SOLANA_NETWORK },
        COINGECKO_TTL.walletPnl,
        cacheKeys.walletPnl(wallet),
      );
    },
  };
}
