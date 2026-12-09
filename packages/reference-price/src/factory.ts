import type { Cache } from '@reiy/cache';
import type { ReferencePriceAdapter } from '@reiy/core';
import type { CommercialProvider } from './commercial.js';
import { createCommercialAdapter } from './commercial.js';
import { createFinnhubAdapter } from './finnhub.js';

export interface ReferencePriceAdapterOptions {
  /** USE_COMMERCIAL_TRADFI_FEED */
  useCommercialFeed: boolean;
  /** FINNHUB_API_KEY, required when useCommercialFeed is false. */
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
  const apiKey = options.finnhubApiKey?.trim();
  if (!apiKey) {
    throw new Error('FINNHUB_API_KEY is required when USE_COMMERCIAL_TRADFI_FEED=false');
  }
  return createFinnhubAdapter({
    apiKey,
    cache,
    fetch,
    now,
    ...(options.finnhubBaseUrl !== undefined && { baseUrl: options.finnhubBaseUrl }),
  });
}
