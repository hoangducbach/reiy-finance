import type { Cache } from '@reiy/cache';
import { UpstreamError } from '@reiy/core';
import { describe, expect, it, vi } from 'vitest';
import { createDailyCloseHistory } from './factory.js';
import {
  createMarketstackHistory,
  marketstackHistoryFailureKey,
  marketstackHistoryLockKey,
  MARKETSTACK_HISTORY_TRANSIENT_RETRY_SECONDS,
  marketstackHistoryCacheKey,
} from './marketstack-history.js';

const API_KEY = 'ms-secret-history-key';
// Wednesday 2026-12-09 10:00 EST: the next bar is due at 20:00 EST (01:00 UTC on the 10th).
const NOW = new Date('2026-12-09T15:00:00Z');
const NEXT_PUBLISH_SECONDS = (Date.parse('2026-12-10T01:00:00Z') - NOW.getTime()) / 1000;

class FakeCache implements Cache {
  readonly store = new Map<string, { value: unknown; ttl: number }>();
  async get<T>(key: string): Promise<T | null> {
    return (this.store.get(key)?.value as T | undefined) ?? null;
  }
  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    this.store.set(key, { value, ttl: ttlSeconds });
  }
  async del(...keys: string[]): Promise<void> {
    for (const key of keys) this.store.delete(key);
  }
}

const bar = (symbol: string, date: string, close: number) => ({
  symbol,
  close,
  open: close,
  exchange: 'XNAS',
  date: `${date}T00:00:00+0000`,
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function setup(respond: () => Response) {
  const cache = new FakeCache();
  const fetchMock = vi.fn(async (_input: string | URL | Request) => respond());
  const history = createMarketstackHistory({
    apiKey: API_KEY,
    cache,
    fetch: fetchMock as unknown as typeof fetch,
    now: () => NOW,
  });
  const url = (index = 0) => new URL(String(fetchMock.mock.calls[index]?.[0]));
  return { history, cache, fetchMock, url };
}

const SERIES = {
  data: [
    // Newest first, as Marketstack sorts; BRK-B comes back with its hyphen.
    bar('NVDA', '2026-12-08', 181.25),
    bar('BRK-B', '2026-12-08', 480),
    bar('NVDA', '2026-12-05', 179.1),
    bar('NVDA', '2026-12-04', 178),
    { symbol: 'NVDA', close: 'bad', date: '2026-12-03' },
  ],
};

describe('createMarketstackHistory', () => {
  it('asks /v2/eod once for every symbol over the last 30 days', async () => {
    const { history, url, fetchMock } = setup(() => jsonResponse(SERIES));
    await history.getDailyCloses(['nvda', 'BRK.B', 'NVDA']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(url().origin + url().pathname).toBe('https://api.marketstack.com/v2/eod');
    expect(url().searchParams.get('symbols')).toBe('NVDA,BRK-B');
    expect(url().searchParams.get('date_from')).toBe('2026-11-09');
    expect(url().searchParams.get('limit')).toBe('1000');
    expect(url().searchParams.get('access_key')).toBe(API_KEY);
  });

  it('returns each series oldest first and an empty one for unknown symbols', async () => {
    const { history } = setup(() => jsonResponse(SERIES));
    const result = await history.getDailyCloses(['NVDA', 'BRK.B', 'ZZZZ']);
    expect(result.get('NVDA')).toEqual([
      { date: '2026-12-04', closeUsd: 178 },
      { date: '2026-12-05', closeUsd: 179.1 },
      { date: '2026-12-08', closeUsd: 181.25 },
    ]);
    expect(result.get('BRK.B')).toEqual([{ date: '2026-12-08', closeUsd: 480 }]);
    expect(result.get('ZZZZ')).toEqual([]);
  });

  it('caches every series, unknown ones too, until the next end-of-day bar', async () => {
    const { history, cache, fetchMock } = setup(() => jsonResponse(SERIES));
    await history.getDailyCloses(['NVDA', 'ZZZZ']);
    expect(cache.store.get(marketstackHistoryCacheKey('NVDA'))?.ttl).toBe(NEXT_PUBLISH_SECONDS);
    expect(cache.store.get(marketstackHistoryCacheKey('ZZZZ'))?.value).toEqual([]);
    await history.getDailyCloses(['ZZZZ', 'NVDA']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('shares one request between concurrent callers', async () => {
    const { history, fetchMock } = setup(() => jsonResponse(SERIES));
    const [a, b] = await Promise.all([
      history.getDailyCloses(['NVDA']),
      history.getDailyCloses(['NVDA']),
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(a.get('NVDA')).toEqual(b.get('NVDA'));
  });

  it('spends at most one request per EOD cycle when Marketstack fails', async () => {
    const { history, cache, fetchMock } = setup(() =>
      jsonResponse({ error: { code: `usage_limit_reached ${API_KEY}` } }, 429),
    );
    const error = await history.getDailyCloses(['NVDA']).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UpstreamError);
    expect(String((error as Error).message)).not.toContain(API_KEY);
    expect(cache.store.get(marketstackHistoryFailureKey(API_KEY))?.ttl).toBe(NEXT_PUBLISH_SECONDS);

    await expect(history.getDailyCloses(['NVDA'])).rejects.toBeInstanceOf(UpstreamError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('lets a new API key retry after the old key failed in the same EOD cycle', async () => {
    const cache = new FakeCache();
    const spent = vi.fn(async () => jsonResponse({ error: { code: 'usage_limit_reached' } }, 429));
    const oldKey = createMarketstackHistory({
      apiKey: 'old-key',
      cache,
      fetch: spent,
      now: () => NOW,
    });
    await expect(oldKey.getDailyCloses(['NVDA'])).rejects.toBeInstanceOf(UpstreamError);

    const fresh = vi.fn(async () => jsonResponse(SERIES));
    const newKey = createMarketstackHistory({
      apiKey: 'new-key',
      cache,
      fetch: fresh,
      now: () => NOW,
    });
    const closes = await newKey.getDailyCloses(['NVDA']);
    expect(fresh).toHaveBeenCalledTimes(1);
    expect(closes.get('NVDA')?.length).toBeGreaterThan(0);
    // The fingerprint names the key without revealing it.
    expect(marketstackHistoryFailureKey('old-key')).not.toContain('old-key');
  });

  it('retries 15 minutes after a transient failure, not a whole cycle', async () => {
    const { history, cache } = setup(() => jsonResponse({ error: { code: 'server_error' } }, 500));
    await expect(history.getDailyCloses(['NVDA'])).rejects.toBeInstanceOf(UpstreamError);
    expect(cache.store.get(marketstackHistoryFailureKey(API_KEY))?.ttl).toBe(
      MARKETSTACK_HISTORY_TRANSIENT_RETRY_SECONDS,
    );
    // The lock is released whatever happened.
    expect(cache.store.has(marketstackHistoryLockKey(API_KEY))).toBe(false);
  });

  it('waits for another instance that holds the loading lock instead of fetching again', async () => {
    const cache = new FakeCache();
    await cache.set(marketstackHistoryLockKey(API_KEY), true, 30);
    const fetchMock = vi.fn(async () => jsonResponse(SERIES));
    const closes = [{ date: '2026-12-08', closeUsd: 181.25 }];
    let polls = 0;
    const history = createMarketstackHistory({
      apiKey: API_KEY,
      cache,
      fetch: fetchMock as unknown as typeof fetch,
      now: () => NOW,
      // The other instance fills the cache while this one waits.
      wait: async () => {
        polls += 1;
        if (polls === 2) await cache.set(marketstackHistoryCacheKey('NVDA'), closes, 60);
      },
    });

    expect((await history.getDailyCloses(['NVDA'])).get('NVDA')).toEqual(closes);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('gives up waiting on a stuck lock without fetching or marking a failure', async () => {
    const cache = new FakeCache();
    await cache.set(marketstackHistoryLockKey(API_KEY), true, 30);
    const fetchMock = vi.fn(async () => jsonResponse(SERIES));
    const history = createMarketstackHistory({
      apiKey: API_KEY,
      cache,
      fetch: fetchMock as unknown as typeof fetch,
      now: () => NOW,
      wait: async () => {},
    });

    await expect(history.getDailyCloses(['NVDA'])).rejects.toBeInstanceOf(UpstreamError);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(cache.store.has(marketstackHistoryFailureKey(API_KEY))).toBe(false);
  });

  it('rejects an unexpected shape without caching it', async () => {
    const { history, cache } = setup(() => jsonResponse({ nope: true }));
    await expect(history.getDailyCloses(['NVDA'])).rejects.toBeInstanceOf(UpstreamError);
    expect(cache.store.has(marketstackHistoryCacheKey('NVDA'))).toBe(false);
  });

  it('never puts the key in a network error', async () => {
    const cache = new FakeCache();
    const history = createMarketstackHistory({
      apiKey: API_KEY,
      cache,
      fetch: (async () => {
        throw new Error(`connect failed for access_key=${API_KEY}`);
      }) as typeof fetch,
      now: () => NOW,
    });
    const error = (await history.getDailyCloses(['NVDA']).catch((e: unknown) => e)) as Error;
    expect(error.message).not.toContain(API_KEY);
    expect(String((error.cause as Error | undefined)?.message)).not.toContain(API_KEY);
  });
});

describe('createDailyCloseHistory', () => {
  it('exists only with a Marketstack key in MVP mode and the history switch on', () => {
    const cache = new FakeCache();
    const on = { historyEnabled: true };
    expect(createDailyCloseHistory({ useCommercialFeed: false, cache, ...on })).toBeNull();
    expect(
      createDailyCloseHistory({ useCommercialFeed: false, cache, finnhubApiKey: 'f', ...on }),
    ).toBeNull();
    expect(
      createDailyCloseHistory({ useCommercialFeed: true, cache, marketstackApiKey: 'm', ...on }),
    ).toBeNull();
    expect(
      createDailyCloseHistory({ useCommercialFeed: false, cache, marketstackApiKey: 'm', ...on }),
    ).not.toBeNull();
  });

  // Marketstack counts every ticker in a request as one request (FAQ), so a daily 20-symbol
  // history read alone would use ~420 of the free plan's 100 monthly requests.
  it('is off unless explicitly enabled, so it never spends the Marketstack quota by default', () => {
    const cache = new FakeCache();
    expect(
      createDailyCloseHistory({ useCommercialFeed: false, cache, marketstackApiKey: 'm' }),
    ).toBeNull();
  });
});
