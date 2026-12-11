import type { Cache } from '@reiy/cache';
import { getOrSet } from '@reiy/cache';
import type { ReferencePriceAdapter, ReferencePriceQuote } from '@reiy/core';
import { UpstreamError } from '@reiy/core';
import { classifyMarketSession, etDateOf, latestRegularCloseDate } from './market-session.js';
import { normalizeSymbol, SymbolNotFoundError } from './symbol.js';

export const FINNHUB_BASE_URL = 'https://finnhub.io/api/v1';
export const FINNHUB_QUOTE_URL = `${FINNHUB_BASE_URL}/quote`;
export const FINNHUB_QUOTE_TTL_SECONDS = 60;
const REQUEST_TIMEOUT_MS = 10_000;
const SERVICE = 'finnhub';

export const finnhubQuoteCacheKey = (symbol: string): string => `ref:finnhub:quote:${symbol}`;

export interface FinnhubAdapterOptions {
  apiKey: string;
  cache: Cache;
  /** Defaults to {@link FINNHUB_BASE_URL}. Overridden in tests and local mocks. */
  baseUrl?: string;
  fetch?: typeof fetch;
  now?: () => Date;
  /**
   * Answer with the latest final NYSE close (`priceKind: 'eod_close'`) instead of the last price.
   * The Command Feed needs closes (spec §8.1 "Honest labels"). Default false.
   */
  closesOnly?: boolean;
}

/** Part of the quote kept in cache. The session is derived on every read. */
interface CachedFinnhubPrice {
  priceUsd: number;
  updatedAtIso: string;
  /** Previous close (`pc`). Absent in entries cached before closes were kept. */
  previousCloseUsd?: number;
}

/**
 * Finnhub /quote response: c current, d change, dp change %, h high, l low,
 * o open, pc previous close, t last update (unix seconds).
 */
interface FinnhubQuoteResponse {
  c: number;
  d: number | null;
  dp: number | null;
  h: number;
  l: number;
  o: number;
  pc: number;
  t: number;
}

function isFinnhubQuote(body: unknown): body is FinnhubQuoteResponse {
  if (typeof body !== 'object' || body === null) return false;
  const { c, t } = body as Record<string, unknown>;
  return typeof c === 'number' && Number.isFinite(c) && typeof t === 'number' && Number.isFinite(t);
}

/** Reference price adapter backed by the Finnhub free tier (spec §6.2, MVP mode). */
export function createFinnhubAdapter(options: FinnhubAdapterOptions): ReferencePriceAdapter {
  const { apiKey, cache } = options;
  if (!apiKey.trim()) throw new Error('Finnhub API key is required');
  const fetchImpl = options.fetch ?? fetch;
  const now = options.now ?? (() => new Date());
  const quoteUrl = `${(options.baseUrl ?? FINNHUB_BASE_URL).replace(/\/+$/, '')}/quote`;

  async function loadPrice(symbol: string): Promise<CachedFinnhubPrice> {
    const url = `${quoteUrl}?symbol=${encodeURIComponent(symbol)}`;
    let response: Response;
    try {
      // The key goes in a header, never in the URL, so it cannot leak via logged URLs.
      response = await fetchImpl(url, {
        headers: { 'X-Finnhub-Token': apiKey, Accept: 'application/json' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      throw new UpstreamError(SERVICE, null, `quote request for ${symbol} failed`, {
        cause: error,
      });
    }

    if (!response.ok) {
      const reason = response.status === 429 ? 'rate limited' : 'request rejected';
      throw new UpstreamError(
        SERVICE,
        response.status,
        `quote for ${symbol} ${reason} (HTTP ${response.status})`,
      );
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch (error) {
      throw new UpstreamError(SERVICE, response.status, `quote for ${symbol} is not valid JSON`, {
        cause: error,
      });
    }
    if (!isFinnhubQuote(body)) {
      throw new UpstreamError(SERVICE, response.status, `quote for ${symbol} has unexpected shape`);
    }
    // Finnhub answers 200 with all-zero fields for symbols it does not know.
    if (body.c === 0 && body.t === 0) throw new SymbolNotFoundError(symbol, SERVICE);
    if (body.c <= 0 || body.t <= 0) {
      throw new UpstreamError(SERVICE, response.status, `quote for ${symbol} has invalid values`);
    }

    return {
      priceUsd: body.c,
      updatedAtIso: new Date(body.t * 1000).toISOString(),
      ...(typeof body.pc === 'number' && body.pc > 0 && { previousCloseUsd: body.pc }),
    };
  }

  /**
   * The latest final close from one /quote. While today's session runs, `t` is today and `c` is
   * live, so the final close is `pc` (the last closed session). Otherwise `c` is the close of `t`'s
   * day. Returns null when the needed value is missing.
   */
  function finalClose(price: CachedFinnhubPrice, at: Date) {
    const closedDate = latestRegularCloseDate(at);
    const tradeDate = etDateOf(new Date(price.updatedAtIso));
    if (tradeDate > closedDate) {
      if (price.previousCloseUsd === undefined) return null;
      return { priceUsd: price.previousCloseUsd, date: closedDate };
    }
    return { priceUsd: price.priceUsd, date: tradeDate };
  }

  return {
    async getQuote(input: string): Promise<ReferencePriceQuote> {
      const symbol = normalizeSymbol(input);
      const price = await getOrSet(
        cache,
        finnhubQuoteCacheKey(symbol),
        FINNHUB_QUOTE_TTL_SECONDS,
        () => loadPrice(symbol),
      );
      const at = now();
      if (options.closesOnly === true) {
        const close = finalClose(price, at);
        if (close === null) {
          throw new UpstreamError(SERVICE, null, `quote for ${symbol} has no previous close`);
        }
        return {
          symbol,
          priceUsd: close.priceUsd,
          session: classifyMarketSession(at),
          // Date-only instant: consumers read the close's day from the first 10 characters.
          updatedAtIso: `${close.date}T00:00:00.000Z`,
          sourceProvider: 'finnhub_mvp',
          priceKind: 'eod_close',
        };
      }
      return {
        symbol,
        priceUsd: price.priceUsd,
        session: classifyMarketSession(at),
        updatedAtIso: price.updatedAtIso,
        sourceProvider: 'finnhub_mvp',
      };
    },
  };
}
