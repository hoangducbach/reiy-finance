import type { Cache } from '@reiy/cache';
import type { ReferencePriceAdapter, ReferencePriceProvider } from '@reiy/core';

export type CommercialProvider = Exclude<ReferencePriceProvider, 'finnhub_mvp'>;

export interface CommercialAdapterOptions {
  apiKey: string;
  cache: Cache;
  provider?: CommercialProvider;
  fetch?: typeof fetch;
  now?: () => Date;
}

/**
 * Placeholder for a commercially licensed feed (Pyth Pro or Massive Stocks
 * Business, spec §6.2). It keeps the adapter interface so the
 * USE_COMMERCIAL_TRADFI_FEED switch is wired, but every quote fails loudly
 * until the integration exists.
 */
export function createCommercialAdapter(options: CommercialAdapterOptions): ReferencePriceAdapter {
  if (!options.apiKey.trim()) throw new Error('Commercial TradFi feed API key is required');
  const provider = options.provider ?? 'pyth_pro';
  return {
    getQuote() {
      return Promise.reject(
        new Error(
          `Commercial reference price feed (${provider}) is not implemented yet; ` +
            'set USE_COMMERCIAL_TRADFI_FEED=false to use Finnhub',
        ),
      );
    },
  };
}
