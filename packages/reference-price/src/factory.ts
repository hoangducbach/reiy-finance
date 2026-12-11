import type { Cache } from '@reiy/cache';
import type { ReferencePriceAdapter } from '@reiy/core';
import type { CommercialProvider } from './commercial.js';
import { createCommercialAdapter } from './commercial.js';
import { createFinnhubAdapter } from './finnhub.js';
import { createMarketstackAdapter } from './marketstack.js';
import { createMarketstackHistory } from './marketstack-history.js';
import type { DailyCloseHistory } from './marketstack-history.js';

export interface ReferencePriceAdapterOptions {
  /** USE_COMMERCIAL_TRADFI_FEED */
  useCommercialFeed: boolean;
  /**
   * MARKETSTACK_API_KEY. With FINNHUB_API_KEY too, Finnhub serves closes and Marketstack is only
   * the fallback: Marketstack counts each ticker as one request (free plan: 100 a month).
   */
  marketstackApiKey?: string;
  /** MARKETSTACK_BASE_URL; defaults to Marketstack's v2 API. */
  marketstackBaseUrl?: string;
  /** MARKETSTACK_HISTORY: serve daily close history (signal confidence). Off by default. */
  historyEnabled?: boolean;
  /** FINNHUB_API_KEY. In MVP mode the primary source of NYSE closes (free: 60 calls a minute). */
  finnhubApiKey?: string;
  /** FINNHUB_BASE_URL; defaults to Finnhub's public API. */
  finnhubBaseUrl?: string;
  /** COMMERCIAL_TRADFI_API_KEY, required when useCommercialFeed is true. */
  commercialApiKey?: string;
  commercialProvider?: CommercialProvider;
  cache: Cache;
  fetch?: typeof fetch;
  now?: () => Date;
}

/** Pick the reference price adapter for the configured mode (spec §6.2). */
export function createReferencePriceAdapter(
  options: ReferencePriceAdapterOptions,
): ReferencePriceAdapter {
  const { cache, fetch, now } = options;
  if (options.useCommercialFeed) {
    const apiKey = options.commercialApiKey?.trim();
    if (!apiKey) {
      throw new Error('COMMERCIAL_TRADFI_API_KEY is required when USE_COMMERCIAL_TRADFI_FEED=true');
    }
    return createCommercialAdapter({
      apiKey,
      cache,
      fetch,
      now,
      provider: options.commercialProvider,
    });
  }
  const marketstackKey = options.marketstackApiKey?.trim();
  const marketstack = marketstackKey
    ? createMarketstackAdapter({
        apiKey: marketstackKey,
        cache,
        fetch,
        now,
        ...(options.marketstackBaseUrl !== undefined && { baseUrl: options.marketstackBaseUrl }),
      })
    : null;
  const finnhubKey = options.finnhubApiKey?.trim();
  // Closes only: the Command Feed compares tokens with "the NYSE close of {date}" (spec §8.1).
  const finnhub = finnhubKey
    ? createFinnhubAdapter({
        apiKey: finnhubKey,
        cache,
        fetch,
        now,
        closesOnly: true,
        ...(options.finnhubBaseUrl !== undefined && { baseUrl: options.finnhubBaseUrl }),
      })
    : null;
  if (finnhub && marketstack) return withFallback(finnhub, marketstack);
  const adapter = finnhub ?? marketstack;
  if (!adapter) {
    throw new Error(
      'MARKETSTACK_API_KEY or FINNHUB_API_KEY is required when USE_COMMERCIAL_TRADFI_FEED=false',
    );
  }
  return adapter;
}

/** Asks `primary` first and `fallback` only when it fails, so the fallback's quota is spared. */
function withFallback(
  primary: ReferencePriceAdapter,
  fallback: ReferencePriceAdapter,
): ReferencePriceAdapter {
  return {
    async getQuote(symbol) {
      try {
        return await primary.getQuote(symbol);
      } catch (primaryError) {
        try {
          return await fallback.getQuote(symbol);
        } catch {
          // The primary's error names the source users rely on; keep it.
          throw primaryError;
        }
      }
    },
  };
}

/**
 * Daily NYSE close history for the Command Feed's signal confidence (spec §8.6), or `null` when
 * the configured feed has none or MARKETSTACK_HISTORY is off: only Marketstack (MVP mode with
 * `MARKETSTACK_API_KEY`) serves it. Without it buy commands simply carry no confidence.
 */
export function createDailyCloseHistory(
  options: ReferencePriceAdapterOptions,
): DailyCloseHistory | null {
  const apiKey = options.marketstackApiKey?.trim();
  // Marketstack counts each ticker in a request as one request, so history is opt-in.
  if (options.useCommercialFeed || !apiKey || options.historyEnabled !== true) return null;
  return createMarketstackHistory({
    apiKey,
    cache: options.cache,
    fetch: options.fetch,
    now: options.now,
    ...(options.marketstackBaseUrl !== undefined && { baseUrl: options.marketstackBaseUrl }),
  });
}
