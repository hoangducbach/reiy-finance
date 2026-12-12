import { createHash } from 'node:crypto';
import type { Cache } from '@reiy/cache';
import type { ReferenceClose } from '@reiy/core';
import { UpstreamError } from '@reiy/core';
import { nextEodPublishAt } from './market-session.js';
import { MARKETSTACK_BASE_URL, toMarketstackSymbol } from './marketstack.js';
import { normalizeSymbol } from './symbol.js';

/**
 * Daily NYSE closes over recent sessions, for the Command Feed's signal confidence (spec §8.6).
 *
 * Budget first: the Marketstack free plan allows 100 requests a month, and `/eod/latest` (the
 * reference close) already spends about one per trading day. So this:
 * - asks for every symbol in ONE `GET /v2/eod?symbols=A,B,…&date_from=…&limit=1000` request
 *   (sessions × symbols stay under the 1000-row page: {@link MARKETSTACK_HISTORY_MAX_SYMBOLS});
 * - caches each symbol's series until the next end-of-day bar is due (20:00 ET on the next NYSE
 *   trading day), symbols Marketstack does not know included (as an empty series);
 * - after a failed request, refuses to call again until that same time, so an outage or a
 *   spent quota costs one request a day, not one per refresh.
 * The whole feature therefore costs at most one request per NYSE trading day (about 21 a month).
 *
 * Like the quote adapter, the key only travels as `access_key`, so URLs are never logged and
 * error messages are built without them.
 */
export interface DailyCloseHistory {
  /**
   * Daily closes per normalized symbol (`BRK.B`), oldest first. A symbol Marketstack does not
   * know maps to an empty list.
   *
   * @throws UpstreamError when Marketstack fails, or failed earlier in the same EOD cycle.
   */
  getDailyCloses(symbols: readonly string[]): Promise<Map<string, ReferenceClose[]>>;
}

/** Calendar days of history asked for: about 21 NYSE sessions. */
export const MARKETSTACK_HISTORY_DAYS = 30;
/** Rows Marketstack returns per page at most. */
const MAX_ROWS = 1000;
/** Symbols per request, so `symbols × sessions` fits in one page (30 days ≤ 23 sessions). */
export const MARKETSTACK_HISTORY_MAX_SYMBOLS = Math.floor(MAX_ROWS / 25);
const MIN_TTL_SECONDS = 60;
const REQUEST_TIMEOUT_MS = 10_000;
const SERVICE = 'marketstack';
const DAY_MS = 24 * 60 * 60 * 1000;

export const marketstackHistoryCacheKey = (symbol: string): string =>
  `ref:marketstack:eod-history:${MARKETSTACK_HISTORY_DAYS}d:${symbol}`;
/**
 * Set after a failed history request; no new request until it expires. Scoped to the API key
 * (a short SHA-256 fingerprint, never the key), so swapping in a new key after a spent quota is
 * not blocked by the old key's failure in the shared cache.
 */
export function marketstackHistoryFailureKey(apiKey: string): string {
  const fingerprint = createHash('sha256').update(apiKey).digest('hex').slice(0, 8);
  return `ref:marketstack:eod-history:failed:${fingerprint}`;
}

/** After a transient failure (network, 5xx, per-second rate limit): retry after this long. */
export const MARKETSTACK_HISTORY_TRANSIENT_RETRY_SECONDS = 15 * 60;
/** Lifetime of the cross-instance "loading" lock; a crashed loader frees it by expiry. */
export const MARKETSTACK_HISTORY_LOCK_SECONDS = 30;
/** How long another instance waits for the lock holder to fill the cache. */
export const MARKETSTACK_HISTORY_LOCK_WAIT_MS = 15_000;
const LOCK_POLL_MS = 1_000;

/** Marketstack error codes that will not clear before the next cycle: quota, plan or key. */
const LASTING_ERROR =
  /usage_limit_reached|function_access_restricted|invalid_access_key|missing_access_key|inactive_user|https_access_restricted/;

export const marketstackHistoryLockKey = (apiKey: string): string =>
  `${marketstackHistoryFailureKey(apiKey)}:loading`;

export interface MarketstackHistoryOptions {
  apiKey: string;
  cache: Cache;
  /** Waits between lock polls; injected so tests do not sleep. */
  wait?: (ms: number) => Promise<void>;
  /** Defaults to {@link MARKETSTACK_BASE_URL}. */
  baseUrl?: string;
  fetch?: typeof fetch;
  now?: () => Date;
}

interface HistoryBar {
  symbol: string;
  close: number;
  date: string;
}

function isHistoryBar(value: unknown): value is HistoryBar {
  if (typeof value !== 'object' || value === null) return false;
  const { symbol, close, date } = value as Record<string, unknown>;
  return (
    typeof symbol === 'string' &&
    typeof close === 'number' &&
    Number.isFinite(close) &&
    close > 0 &&
    typeof date === 'string' &&
    /^\d{4}-\d{2}-\d{2}/.test(date)
  );
}

export function createMarketstackHistory(options: MarketstackHistoryOptions): DailyCloseHistory {
  const { apiKey, cache } = options;
  if (!apiKey.trim()) throw new Error('Marketstack API key is required');
  const fetchImpl = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const now = options.now ?? (() => new Date());
  const failureKey = marketstackHistoryFailureKey(apiKey);
  const lockKey = marketstackHistoryLockKey(apiKey);
  const wait =
    options.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const eodUrl = `${(options.baseUrl ?? MARKETSTACK_BASE_URL).replace(/\/+$/, '')}/eod`;
  const redact = (text: string): string => text.split(apiKey).join('[redacted]');
  /** Requests in flight, by symbol: concurrent callers share one request. */
  const inflight = new Map<string, Promise<ReferenceClose[]>>();

  function ttlSeconds(): number {
    const at = now();
    const seconds = Math.floor((nextEodPublishAt(at).getTime() - at.getTime()) / 1000);
    return Math.max(MIN_TTL_SECONDS, seconds);
  }

  async function fetchSeries(symbols: readonly string[]): Promise<Map<string, ReferenceClose[]>> {
    const dateFrom = new Date(now().getTime() - MARKETSTACK_HISTORY_DAYS * DAY_MS)
      .toISOString()
      .slice(0, 10);
    const params = new URLSearchParams({
      symbols: symbols.map(toMarketstackSymbol).join(','),
      date_from: dateFrom,
      limit: String(MAX_ROWS),
      access_key: apiKey,
    });
    let response: Response;
    try {
      response = await fetchImpl(`${eodUrl}?${params.toString()}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      throw new UpstreamError(SERVICE, null, 'eod history request failed', {
        cause: error instanceof Error ? new Error(redact(error.message)) : undefined,
      });
    }
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new UpstreamError(SERVICE, response.status, 'eod history answered non-JSON');
    }
    if (!response.ok) {
      const error = (body as { error?: { code?: unknown } } | null)?.error;
      const code = typeof error?.code === 'string' ? redact(error.code).slice(0, 60) : 'unknown';
      throw new UpstreamError(
        SERVICE,
        response.status,
        `eod history rejected (HTTP ${response.status}, ${code})`,
      );
    }
    const data = (body as { data?: unknown } | null)?.data;
    if (!Array.isArray(data)) {
      throw new UpstreamError(SERVICE, response.status, 'eod history has an unexpected shape');
    }
    const byDate = new Map<string, Map<string, number>>(symbols.map((s) => [s, new Map()]));
    for (const item of data) {
      if (!isHistoryBar(item)) continue;
      const symbol = item.symbol.toUpperCase().replace(/-/g, '.');
      byDate.get(symbol)?.set(item.date.slice(0, 10), item.close);
    }
    const series = new Map<string, ReferenceClose[]>();
    for (const [symbol, closes] of byDate) {
      series.set(
        symbol,
        [...closes.entries()]
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([date, closeUsd]) => ({ date, closeUsd })),
      );
    }
    return series;
  }

  /**
   * How long a failure blocks new requests: a quota, plan or key error until the next end-of-day
   * bar (retrying would only spend requests), anything else 15 minutes (a timeout or a 5xx must
   * not cost a whole weekend of confidence).
   */
  function failureTtlSeconds(error: unknown): number {
    const lasting =
      error instanceof UpstreamError &&
      (error.status === 401 || error.status === 403 || LASTING_ERROR.test(error.message));
    return lasting
      ? ttlSeconds()
      : Math.min(ttlSeconds(), MARKETSTACK_HISTORY_TRANSIENT_RETRY_SECONDS);
  }

  async function readCached(symbols: readonly string[]) {
    const found = new Map<string, ReferenceClose[]>();
    for (const symbol of symbols) {
      const cached = await cache.get<ReferenceClose[]>(marketstackHistoryCacheKey(symbol));
      if (cached !== null) found.set(symbol, cached);
    }
    return found;
  }

  /**
   * Another server instance holds the loading lock: wait for it to fill the cache instead of
   * spending the same requests again (Marketstack counts every ticker as one request).
   */
  async function awaitOtherLoader(symbols: readonly string[]) {
    for (let waited = 0; waited < MARKETSTACK_HISTORY_LOCK_WAIT_MS; waited += LOCK_POLL_MS) {
      await wait(LOCK_POLL_MS);
      const found = await readCached(symbols);
      if (found.size === symbols.length) return found;
      if ((await cache.get<boolean>(lockKey)) === null) break;
    }
    throw new UpstreamError(SERVICE, null, 'eod history is being loaded by another instance');
  }

  async function load(symbols: readonly string[]): Promise<Map<string, ReferenceClose[]>> {
    if ((await cache.get<boolean>(failureKey)) !== null) {
      throw new UpstreamError(SERVICE, null, 'eod history failed earlier today; not retried');
    }
    // Best effort, not atomic: it narrows the window in which two instances both fetch.
    if ((await cache.get<boolean>(lockKey)) !== null) return awaitOtherLoader(symbols);
    await cache.set(lockKey, true, MARKETSTACK_HISTORY_LOCK_SECONDS);
    try {
      const series = await fetchSeries(symbols);
      const ttl = ttlSeconds();
      await Promise.all(
        [...series].map(([symbol, closes]) =>
          cache.set(marketstackHistoryCacheKey(symbol), closes, ttl),
        ),
      );
      return series;
    } catch (error) {
      await cache.set(failureKey, true, failureTtlSeconds(error));
      throw error;
    } finally {
      await cache.del(lockKey);
    }
  }

  /** Cached series first; one request (per chunk) for the symbols not cached. */
  async function readCachedThenLoad(
    symbols: readonly string[],
  ): Promise<Map<string, ReferenceClose[]>> {
    const result = new Map<string, ReferenceClose[]>();
    const missing: string[] = [];
    for (const symbol of symbols) {
      const cached = await cache.get<ReferenceClose[]>(marketstackHistoryCacheKey(symbol));
      if (cached !== null) result.set(symbol, cached);
      else missing.push(symbol);
    }
    for (let i = 0; i < missing.length; i += MARKETSTACK_HISTORY_MAX_SYMBOLS) {
      const series = await load(missing.slice(i, i + MARKETSTACK_HISTORY_MAX_SYMBOLS));
      for (const [symbol, closes] of series) result.set(symbol, closes);
    }
    return result;
  }

  return {
    async getDailyCloses(input) {
      const symbols = [...new Set(input.map(normalizeSymbol))];
      // Joined synchronously, before any await, so concurrent callers share one request.
      const pending = new Map<string, Promise<ReferenceClose[]>>();
      for (const symbol of symbols) {
        const shared = inflight.get(symbol);
        if (shared !== undefined) pending.set(symbol, shared);
      }
      const own = symbols.filter((symbol) => !pending.has(symbol));
      const loading = readCachedThenLoad(own);
      for (const symbol of own) {
        const one = loading.then((series) => series.get(symbol) ?? []);
        pending.set(symbol, one);
        inflight.set(symbol, one);
        // Cleared once settled; failures surface through the awaits below.
        void one.then(
          () => inflight.delete(symbol),
          () => inflight.delete(symbol),
        );
      }
      const result = new Map<string, ReferenceClose[]>();
      for (const symbol of symbols) result.set(symbol, await pending.get(symbol)!);
      return result;
    },
  };
}
