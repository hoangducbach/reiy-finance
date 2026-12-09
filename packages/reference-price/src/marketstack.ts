import type { Cache } from '@reiy/cache';
import type { ReferencePriceAdapter, ReferencePriceQuote } from '@reiy/core';
import { UpstreamError } from '@reiy/core';
import {
  classifyMarketSession,
  latestPublishedEodDate,
  nextEodPublishAt,
} from './market-session.js';
import { normalizeSymbol, SymbolNotFoundError } from './symbol.js';

/**
 * Marketstack v2 end-of-day adapter (https://docs.apilayer.com/marketstack/docs/getting-started).
 *
 * Built for the free plan, which only serves end-of-day data (intraday and /stockprice answer
 * 403 function_access_restricted) and allows 100 requests a month at 5 requests a second.
 * So it:
 * - batches every symbol asked for within a short window into one
 *   `GET /v2/eod/latest?symbols=A,B,...` request (one request whatever the symbol count, up to
 *   {@link MARKETSTACK_MAX_SYMBOLS_PER_REQUEST});
 * - caches each close until the next end-of-day bar is expected (20:00 ET on the next NYSE
 *   trading day), retrying hourly while the latest bar is still missing;
 * - labels quotes `eod_close` so the UI never shows them as live prices.
 *
 * Marketstack only accepts the key as the `access_key` query parameter, so request URLs are never
 * logged and every error message is built without the URL.
 */
export const MARKETSTACK_BASE_URL = 'https://api.marketstack.com/v2';
export const MARKETSTACK_MAX_SYMBOLS_PER_REQUEST = 100;
/** Retry interval while the newest expected bar has not been published yet. */
export const MARKETSTACK_STALE_RETRY_SECONDS = 60 * 60;
const MIN_TTL_SECONDS = 60;
const BATCH_WINDOW_MS = 25;
const REQUEST_TIMEOUT_MS = 10_000;
const SERVICE = 'marketstack';

export const marketstackEodCacheKey = (symbol: string): string => `ref:marketstack:eod:${symbol}`;

export interface MarketstackAdapterOptions {
  apiKey: string;
  cache: Cache;
  /** Defaults to {@link MARKETSTACK_BASE_URL}. Overridden in tests and local mocks. */
  baseUrl?: string;
  fetch?: typeof fetch;
  now?: () => Date;
}

/** Part of the quote kept in cache. The session is derived on every read. */
interface CachedEodClose {
  priceUsd: number;
  /** Bar date as ISO-8601. */
  updatedAtIso: string;
}

/** One element of `data` in the `/eod/latest` response. */
interface MarketstackEodBar {
  symbol: string;
  close: number;
  date: string;
}

interface Waiter {
  resolve: (value: CachedEodClose) => void;
  reject: (reason: unknown) => void;
}

function isEodBar(value: unknown): value is MarketstackEodBar {
  if (typeof value !== 'object' || value === null) return false;
  const { symbol, close, date } = value as Record<string, unknown>;
  return (
    typeof symbol === 'string' &&
    typeof close === 'number' &&
    Number.isFinite(close) &&
    close > 0 &&
    typeof date === 'string' &&
    !Number.isNaN(Date.parse(date))
  );
}

/** Marketstack writes class shares with a hyphen (`BRK-B`); the app uses a dot (`BRK.B`). */
export function toMarketstackSymbol(symbol: string): string {
  return symbol.replace(/\./g, '-');
}

/** Reference price adapter backed by Marketstack end-of-day closes (spec §6.2, MVP mode). */
export function createMarketstackAdapter(
  options: MarketstackAdapterOptions,
): ReferencePriceAdapter {
  const { apiKey, cache } = options;
  if (!apiKey.trim()) throw new Error('Marketstack API key is required');
  const fetchImpl = options.fetch ?? fetch;
  const now = options.now ?? (() => new Date());
  const eodUrl = `${(options.baseUrl ?? MARKETSTACK_BASE_URL).replace(/\/+$/, '')}/eod/latest`;

  const redact = (text: string): string => text.split(apiKey).join('[redacted]');

  /** Seconds to keep a bar: until the next bar is due, or one hour if this bar is already stale. */
  function ttlSeconds(bar: CachedEodClose): number {
    const at = now();
    const barDate = bar.updatedAtIso.slice(0, 10);
    if (barDate < latestPublishedEodDate(at)) return MARKETSTACK_STALE_RETRY_SECONDS;
    const seconds = Math.floor((nextEodPublishAt(at).getTime() - at.getTime()) / 1000);
    return Math.max(MIN_TTL_SECONDS, seconds);
  }

  async function fetchBars(symbols: readonly string[]): Promise<Map<string, CachedEodClose>> {
    const params = new URLSearchParams({
      symbols: symbols.map(toMarketstackSymbol).join(','),
      limit: String(MARKETSTACK_MAX_SYMBOLS_PER_REQUEST),
      access_key: apiKey,
    });
    let response: Response;
    try {
      response = await fetchImpl(`${eodUrl}?${params.toString()}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      // Never pass the URL or the raw error message: both can contain the key.
      throw new UpstreamError(SERVICE, null, `eod/latest request failed`, {
        cause: error instanceof Error ? new Error(redact(error.message)) : undefined,
      });
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new UpstreamError(SERVICE, response.status, `eod/latest answered non-JSON`);
    }

    if (!response.ok) {
      const error = (body as { error?: { code?: unknown } } | null)?.error;
      const code = typeof error?.code === 'string' ? redact(error.code).slice(0, 60) : 'unknown';
      throw new UpstreamError(
        SERVICE,
        response.status,
        `eod/latest rejected (HTTP ${response.status}, ${code})`,
      );
    }

    const data = (body as { data?: unknown } | null)?.data;
    if (!Array.isArray(data)) {
      throw new UpstreamError(SERVICE, response.status, `eod/latest has an unexpected shape`);
    }
    const bars = new Map<string, CachedEodClose>();
    for (const item of data) {
      if (!isEodBar(item)) continue;
      // Keep the newest bar per symbol; the endpoint returns one per symbol today.
      const symbol = item.symbol.toUpperCase().replace(/-/g, '.');
      const updatedAtIso = new Date(item.date).toISOString();
      const previous = bars.get(symbol);
      if (previous === undefined || previous.updatedAtIso < updatedAtIso) {
        bars.set(symbol, { priceUsd: item.close, updatedAtIso });
      }
    }
    return bars;
  }

  let pending = new Map<string, Waiter[]>();
  let timer: ReturnType<typeof setTimeout> | null = null;

  async function flush(batch: Map<string, Waiter[]>): Promise<void> {
    const symbols = [...batch.keys()];
    for (let i = 0; i < symbols.length; i += MARKETSTACK_MAX_SYMBOLS_PER_REQUEST) {
      const chunk = symbols.slice(i, i + MARKETSTACK_MAX_SYMBOLS_PER_REQUEST);
      try {
        const bars = await fetchBars(chunk);
        for (const symbol of chunk) {
          const waiters = batch.get(symbol) ?? [];
          const bar = bars.get(symbol);
          if (bar === undefined) {
            const error = new SymbolNotFoundError(symbol, SERVICE);
            for (const waiter of waiters) waiter.reject(error);
            continue;
          }
          await cache.set(marketstackEodCacheKey(symbol), bar, ttlSeconds(bar));
          for (const waiter of waiters) waiter.resolve(bar);
        }
      } catch (error) {
        for (const symbol of chunk)
          for (const waiter of batch.get(symbol) ?? []) waiter.reject(error);
      }
    }
  }

  function load(symbol: string): Promise<CachedEodClose> {
    return new Promise((resolve, reject) => {
      const waiters = pending.get(symbol) ?? [];
      waiters.push({ resolve, reject });
      pending.set(symbol, waiters);
      if (timer === null) {
        timer = setTimeout(() => {
          const batch = pending;
          pending = new Map();
          timer = null;
          void flush(batch);
        }, BATCH_WINDOW_MS);
      }
    });
  }

  return {
    async getQuote(input: string): Promise<ReferencePriceQuote> {
      const symbol = normalizeSymbol(input);
      const bar =
        (await cache.get<CachedEodClose>(marketstackEodCacheKey(symbol))) ?? (await load(symbol));
      return {
        symbol,
        priceUsd: bar.priceUsd,
        session: classifyMarketSession(now()),
        updatedAtIso: bar.updatedAtIso,
        sourceProvider: 'marketstack_eod',
        priceKind: 'eod_close',
      };
    },
  };
}
