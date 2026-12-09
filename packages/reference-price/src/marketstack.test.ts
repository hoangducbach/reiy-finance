import type { Cache } from '@reiy/cache';
import { UpstreamError } from '@reiy/core';
import { describe, expect, it, vi } from 'vitest';
import {
  createMarketstackAdapter,
  MARKETSTACK_STALE_RETRY_SECONDS,
  marketstackEodCacheKey,
  toMarketstackSymbol,
} from './marketstack.js';
import { InvalidSymbolError, SymbolNotFoundError } from './symbol.js';

const API_KEY = 'ms-secret-test-key';
// Wednesday 2026-12-09 10:00 EST: the latest published bar is Tuesday 2026-12-08.
const NOW = new Date('2026-12-09T15:00:00Z');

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

function bar(symbol: string, close: number, date = '2026-12-08T00:00:00+0000') {
  return { symbol, close, open: close, high: close, low: close, volume: 1, exchange: 'XNAS', date };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function setup(respond: (url: URL) => Response | Promise<Response>) {
  const cache = new FakeCache();
  const fetchMock = vi.fn(async (input: string | URL | Request) => respond(new URL(String(input))));
  const adapter = createMarketstackAdapter({
    apiKey: API_KEY,
    cache,
    fetch: fetchMock as unknown as typeof fetch,
    now: () => NOW,
  });
  const url = (index = 0) => new URL(String(fetchMock.mock.calls[index]?.[0]));
  return { adapter, cache, fetchMock, url };
}

async function captureError(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof Error) return error;
    throw new Error('Rejected with a non-Error value', { cause: error });
  }
  throw new Error('Expected the promise to reject');
}

describe('createMarketstackAdapter', () => {
  it('requests /v2/eod/latest with the symbols and the access_key param', async () => {
    const { adapter, url } = setup(() => jsonResponse({ data: [bar('NVDA', 129.86)] }));
    await adapter.getQuote('nvda');

    expect(url().origin + url().pathname).toBe('https://api.marketstack.com/v2/eod/latest');
    expect(url().searchParams.get('symbols')).toBe('NVDA');
    expect(url().searchParams.get('access_key')).toBe(API_KEY);
    expect(url().searchParams.get('limit')).toBe('100');
  });

  it('returns the close labelled as an end-of-day price', async () => {
    const { adapter } = setup(() => jsonResponse({ data: [bar('NVDA', 129.86)] }));
    await expect(adapter.getQuote('NVDA')).resolves.toEqual({
      symbol: 'NVDA',
      priceUsd: 129.86,
      session: 'REGULAR',
      updatedAtIso: '2026-12-08T00:00:00.000Z',
      sourceProvider: 'marketstack_eod',
      priceKind: 'eod_close',
    });
  });

  it('batches symbols requested together into one request', async () => {
    const { adapter, fetchMock, url } = setup(() =>
      jsonResponse({ data: [bar('NVDA', 1), bar('TSLA', 2), bar('AAPL', 3)] }),
    );
    const quotes = await Promise.all(['NVDA', 'TSLA', 'AAPL'].map((s) => adapter.getQuote(s)));

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(url().searchParams.get('symbols')).toBe('NVDA,TSLA,AAPL');
    expect(quotes.map((q) => q.priceUsd)).toEqual([1, 2, 3]);
  });

  it('serves repeated calls from the cache', async () => {
    const { adapter, fetchMock } = setup(() => jsonResponse({ data: [bar('NVDA', 1)] }));
    await adapter.getQuote('NVDA');
    await adapter.getQuote('NVDA');
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('caches a fresh bar until the next bar is due (20:00 ET)', async () => {
    const { adapter, cache } = setup(() => jsonResponse({ data: [bar('NVDA', 1)] }));
    await adapter.getQuote('NVDA');
    // 2026-12-09T15:00Z -> 2026-12-10T01:00Z is 10 hours.
    expect(cache.store.get(marketstackEodCacheKey('NVDA'))?.ttl).toBe(10 * 60 * 60);
  });

  it('retries hourly while the newest expected bar is missing', async () => {
    const { adapter, cache } = setup(() =>
      jsonResponse({ data: [bar('NVDA', 1, '2026-12-07T00:00:00+0000')] }),
    );
    await adapter.getQuote('NVDA');
    expect(cache.store.get(marketstackEodCacheKey('NVDA'))?.ttl).toBe(
      MARKETSTACK_STALE_RETRY_SECONDS,
    );
  });

  it('sends class shares with a hyphen and maps them back to a dot', async () => {
    const { adapter, url } = setup(() => jsonResponse({ data: [bar('BRK-B', 480.5)] }));
    const quote = await adapter.getQuote('brk.b');
    expect(url().searchParams.get('symbols')).toBe('BRK-B');
    expect(quote.symbol).toBe('BRK.B');
    expect(quote.priceUsd).toBe(480.5);
    expect(toMarketstackSymbol('BF.B')).toBe('BF-B');
  });

  it('rejects only the symbols missing from the response', async () => {
    const { adapter } = setup(() => jsonResponse({ data: [bar('NVDA', 1)] }));
    const [found, missing] = await Promise.allSettled([
      adapter.getQuote('NVDA'),
      adapter.getQuote('ZZZZQ'),
    ]);
    expect(found.status).toBe('fulfilled');
    expect(missing.status === 'rejected' && missing.reason).toBeInstanceOf(SymbolNotFoundError);
  });

  it('maps a plan restriction to an UpstreamError without the key', async () => {
    const { adapter } = setup(() =>
      jsonResponse(
        {
          error: {
            code: 'function_access_restricted',
            message: `Your plan does not support this (${API_KEY})`,
          },
        },
        403,
      ),
    );
    const error = await captureError(adapter.getQuote('NVDA'));
    expect(error).toBeInstanceOf(UpstreamError);
    expect((error as UpstreamError).status).toBe(403);
    expect(error.message).toContain('function_access_restricted');
    expect(error.message).not.toContain(API_KEY);
  });

  it('maps a quota error to status 429', async () => {
    const { adapter } = setup(() =>
      jsonResponse({ error: { code: 'too_many_requests', message: 'quota' } }, 429),
    );
    const error = await captureError(adapter.getQuote('NVDA'));
    expect((error as UpstreamError).status).toBe(429);
  });

  it('never leaks the key from a network error', async () => {
    const { adapter } = setup(() => {
      throw new TypeError(`fetch failed for https://api.marketstack.com/v2?access_key=${API_KEY}`);
    });
    const error = await captureError(adapter.getQuote('NVDA'));
    expect(error).toBeInstanceOf(UpstreamError);
    expect(error.message).not.toContain(API_KEY);
    expect(String((error.cause as Error | undefined)?.message)).not.toContain(API_KEY);
  });

  it('rejects an unexpected body shape', async () => {
    const { adapter } = setup(() => jsonResponse({ nope: true }));
    expect(await captureError(adapter.getQuote('NVDA'))).toBeInstanceOf(UpstreamError);
  });

  it('rejects an invalid symbol without fetching', async () => {
    const { adapter, fetchMock } = setup(() => jsonResponse({ data: [] }));
    await expect(adapter.getQuote('A B')).rejects.toBeInstanceOf(InvalidSymbolError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uses a custom base URL', async () => {
    const fetchMock = vi.fn(async (_input: string | URL | Request) =>
      jsonResponse({ data: [bar('NVDA', 1)] }),
    );
    const adapter = createMarketstackAdapter({
      apiKey: API_KEY,
      cache: new FakeCache(),
      baseUrl: 'http://mock-upstream:4010/marketstack/v2/',
      fetch: fetchMock as unknown as typeof fetch,
      now: () => NOW,
    });
    await adapter.getQuote('NVDA');
    expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(
      /^http:\/\/mock-upstream:4010\/marketstack\/v2\/eod\/latest\?/,
    );
  });

  it('requires an API key', () => {
    expect(() =>
      createMarketstackAdapter({ apiKey: ' ', cache: new FakeCache(), now: () => NOW }),
    ).toThrow(/key is required/);
  });
});
