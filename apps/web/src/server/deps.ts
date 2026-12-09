import { createMemoryCache, createUpstashCache } from '@reiy/cache';
import type { Cache } from '@reiy/cache';
import { createCoinGeckoClient } from '@reiy/coingecko';
import type { CoinGeckoClient } from '@reiy/coingecko';
import { loadServerConfig } from '@reiy/config';
import type { ServerConfig } from '@reiy/config';
import type { ReferencePriceAdapter } from '@reiy/core';
import { createJupiterClient } from '@reiy/jupiter';
import type { JupiterClient } from '@reiy/jupiter';
import { createReferencePriceAdapter } from '@reiy/reference-price';
import { createConnection } from '@reiy/solana';
import type { Connection } from '@solana/web3.js';

const UPSTREAM_TIMEOUT_MS = 10_000;

/** Everything a route handler needs. Handlers receive it as an argument so tests can fake it. */
export interface ServerDeps {
  config: ServerConfig;
  cache: Cache;
  coingecko: CoinGeckoClient;
  jupiter: JupiterClient;
  solana: Connection;
  referencePrice: ReferencePriceAdapter;
  /** Milliseconds since the epoch. */
  now: () => number;
}

export function createServerDeps(config: ServerConfig): ServerDeps {
  // Without Upstash the cache is per server instance: fine for local runs and tests.
  const cache = config.upstash ? createUpstashCache(config.upstash) : createMemoryCache();
  return {
    config,
    cache,
    coingecko: createCoinGeckoClient({
      ...config.coingecko,
      cache,
      timeoutMs: UPSTREAM_TIMEOUT_MS,
    }),
    jupiter: createJupiterClient({
      baseUrl: config.jupiter.baseUrl,
      timeoutMs: UPSTREAM_TIMEOUT_MS,
      ...(config.jupiter.apiKey !== undefined && { apiKey: config.jupiter.apiKey }),
      // Referral params disable automatic gasless, so they are only sent when configured
      // on purpose (spec §4.2 decision: off in the MVP).
      ...(config.jupiter.referralAccount !== undefined &&
        config.jupiter.referralFeeBps !== undefined && {
          referral: {
            account: config.jupiter.referralAccount,
            feeBps: config.jupiter.referralFeeBps,
          },
        }),
    }),
    solana: createConnection(config.solana.rpcUrl),
    referencePrice: createReferencePriceAdapter({
      useCommercialFeed: config.tradfi.useCommercialFeed,
      cache,
      finnhubBaseUrl: config.tradfi.finnhubBaseUrl,
      marketstackBaseUrl: config.tradfi.marketstackBaseUrl,
      ...(config.tradfi.marketstackApiKey !== undefined && {
        marketstackApiKey: config.tradfi.marketstackApiKey,
      }),
      ...(config.tradfi.finnhubApiKey !== undefined && {
        finnhubApiKey: config.tradfi.finnhubApiKey,
      }),
      ...(config.tradfi.commercialApiKey !== undefined && {
        commercialApiKey: config.tradfi.commercialApiKey,
      }),
    }),
    now: Date.now,
  };
}

let instance: ServerDeps | undefined;

/** Lazily builds the dependencies from `process.env` once per server process. */
export function getServerDeps(): ServerDeps {
  instance ??= createServerDeps(loadServerConfig());
  return instance;
}
