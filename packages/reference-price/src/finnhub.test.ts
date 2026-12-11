import type { Cache } from '@reiy/cache';
import { UpstreamError } from '@reiy/core';
import { describe, expect, it, vi } from 'vitest';
import { createFinnhubAdapter, FINNHUB_QUOTE_URL } from './finnhub.js';
import { InvalidSymbolError, SymbolNotFoundError } from './symbol.js';

const API_KEY = 'test-secret-finnhub-key-123';

class FakeCache implements Cache {
  readonly store = new Map<string, { value: unknown; ttlSeconds: number }>();

  async get<T>(key: string): Promise<T | null> {
    return (this.store.get(key)?.value as T | undefined) ?? null;
  }

  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    this.store.set(key, { value, ttlSeconds });
  }

  async del(...keys: string[]): Promise<void> {
    for (const key of keys) this.store.delete(key);
  }
}

const AAPL_QUOTE = {
  c: 231.45,
  d: 1.2,
  dp: 0.52,
  h: 232.1,
  l: 229.8,
  o: 230.0,
  pc: 230.25,
  t: 1_768_242_600, // 2026-01-12T18:30:00Z
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function setup(
  respond: () => Response | Promise<Response> = () => jsonResponse(AAPL_QUOTE),
  closesOnly = false,
) {
  const cache = new FakeCache();
  const fetchMock = vi.fn<typeof fetch>(async () => respond());
  let current = new Date('2026-01-12T15:00:00Z'); // Monday 10:00 EST
  const adapter = createFinnhubAdapter({
    apiKey: API_KEY,
    cache,
    fetch: fetchMock,
    now: () => current,
    closesOnly,
  });
  return {
    adapter,
    cache,
    fetchMock,
    setNow: (iso: string) => {
      current = new Date(iso);
    },
  };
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

describe('createFinnhubAdapter', () => {
  it('calls the quote endpoint with the key in the X-Finnhub-Token header only', async () => {
    const { adapter, fetchMock } = setup();
    await adapter.getQuote('AAPL');

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(`${FINNHUB_QUOTE_URL}?symbol=AAPL`);
    expect(String(url)).not.toContain(API_KEY);
    expect(new Headers(init?.headers).get('X-Finnhub-Token')).toBe(API_KEY);
  });

  it('uses a custom base URL when given, ignoring a trailing slash', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(AAPL_QUOTE));
    const adapter = createFinnhubAdapter({
      apiKey: API_KEY,
      cache: new FakeCache(),
      baseUrl: 'http://mock-upstream:4010/finnhub/',
      fetch: fetchMock,
      now: () => new Date('2026-01-12T15:00:00Z'),
    });
    await adapter.getQuote('AAPL');
    expect(String(fetchMock.mock.calls[0]![0])).toBe(
      'http://mock-upstream:4010/finnhub/quote?symbol=AAPL',
    );
  });

  it('maps the Finnhub response to a ReferencePriceQuote', async () => {
    const { adapter } = setup();
    await expect(adapter.getQuote('AAPL')).resolves.toEqual({
      symbol: 'AAPL',
      priceUsd: 231.45,
      session: 'REGULAR',
      updatedAtIso: '2026-01-12T18:30:00.000Z',
      sourceProvider: 'finnhub_mvp',
    });
  });

  it('normalizes the symbol before requesting and caching', async () => {
    const { adapter, cache, fetchMock } = setup();
    const quote = await adapter.getQuote('  brk.b ');

    expect(quote.symbol).toBe('BRK.B');
    expect(String(fetchMock.mock.calls[0]![0])).toBe(`${FINNHUB_QUOTE_URL}?symbol=BRK.B`);
    expect(cache.store.has('ref:finnhub:quote:BRK.B')).toBe(true);
  });

  it.each(['', 'AAPL1', 'TOOLONGSYMB', 'BRK/B', 'A B'])(
    'rejects invalid symbol %j without fetching',
    async (symbol) => {
      const { adapter, fetchMock } = setup();
      await expect(adapter.getQuote(symbol)).rejects.toBeInstanceOf(InvalidSymbolError);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it('caches the price for 60 seconds per symbol', async () => {
    const { adapter, cache, fetchMock } = setup();
    await adapter.getQuote('AAPL');
    await adapter.getQuote('aapl');

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(cache.store.get('ref:finnhub:quote:AAPL')?.ttlSeconds).toBe(60);
    const cached = JSON.stringify(cache.store.get('ref:finnhub:quote:AAPL')?.value);
    expect(cached).not.toContain(API_KEY);

    await adapter.getQuote('MSFT');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('derives the session from now() on every call, even on a cache hit', async () => {
    const { adapter, fetchMock, setNow } = setup();
    expect((await adapter.getQuote('AAPL')).session).toBe('REGULAR');

    setNow('2026-01-12T21:00:00Z'); // 16:00 EST
    expect((await adapter.getQuote('AAPL')).session).toBe('AFTER_HOURS');
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('throws SymbolNotFoundError when Finnhub returns zeros, and does not cache it', async () => {
    const { adapter, cache } = setup(() =>
      jsonResponse({ c: 0, d: null, dp: null, h: 0, l: 0, o: 0, pc: 0, t: 0 }),
    );
    const error = await captureError(adapter.getQuote('ZZZZ'));

    expect(error).toBeInstanceOf(SymbolNotFoundError);
    expect(error.message).toContain('ZZZZ');
    expect(cache.store.size).toBe(0);
  });

  it.each([
    [401, /request rejected \(HTTP 401\)/],
    [429, /rate limited \(HTTP 429\)/],
    [500, /request rejected \(HTTP 500\)/],
  ])('maps HTTP %i to UpstreamError', async (status, message) => {
    const { adapter, cache } = setup(() => jsonResponse({ error: 'nope' }, status));
    const error = await captureError(adapter.getQuote('AAPL'));

    expect(error).toBeInstanceOf(UpstreamError);
    expect(error).toMatchObject({ service: 'finnhub', status });
    expect(error.message).toMatch(message);
    expect(error.message).not.toContain(API_KEY);
    expect(cache.store.size).toBe(0);
  });

  it('wraps network failures in UpstreamError without the key', async () => {
    const { adapter } = setup(() => {
      throw new TypeError('fetch failed');
    });
    const error = await captureError(adapter.getQuote('AAPL'));

    expect(error).toBeInstanceOf(UpstreamError);
    expect(error).toMatchObject({ service: 'finnhub', status: null });
    expect(error.message).not.toContain(API_KEY);
  });

  it.each([
    ['a non-JSON body', () => new Response('<html>oops</html>', { status: 200 })],
    ['an unexpected shape', () => jsonResponse({ price: 1 })],
    ['a zero timestamp with a price', () => jsonResponse({ ...AAPL_QUOTE, t: 0 })],
  ])('rejects %s with UpstreamError', async (_label, respond) => {
    const { adapter } = setup(respond);
    const error = await captureError(adapter.getQuote('AAPL'));

    expect(error).toBeInstanceOf(UpstreamError);
    expect(error.message).not.toContain(API_KEY);
  });

  it('requires an API key', () => {
    expect(() => createFinnhubAdapter({ apiKey: ' ', cache: new FakeCache() })).toThrow(
      /API key is required/,
    );
  });
});

describe('createFinnhubAdapter with closesOnly', () => {
  it('answers the previous close while today’s session runs', async () => {
    // now Monday 10:00 EST; t is Monday 13:30 EST (live price).
    const { adapter } = setup(undefined, true);
    const quote = await adapter.getQuote('AAPL');
    expect(quote).toMatchObject({
      priceUsd: AAPL_QUOTE.pc,
      priceKind: 'eod_close',
      updatedAtIso: '2026-01-09T00:00:00.000Z',
    });
  });

  it('answers the day’s close after 16:00 ET', async () => {
    const closeQuote = { ...AAPL_QUOTE, t: 1_768_251_600 }; // Monday 16:00 EST
    const { adapter, setNow } = setup(() => jsonResponse(closeQuote), true);
    setNow('2026-01-12T23:00:00Z');
    const quote = await adapter.getQuote('AAPL');
    expect(quote).toMatchObject({
      priceUsd: AAPL_QUOTE.c,
      priceKind: 'eod_close',
      updatedAtIso: '2026-01-12T00:00:00.000Z',
    });
  });

  it('answers Friday’s close on the weekend', async () => {
    const fridayClose = { ...AAPL_QUOTE, t: 1_767_992_400 }; // Friday 2026-01-09 16:00 EST
    const { adapter, setNow } = setup(() => jsonResponse(fridayClose), true);
    setNow('2026-01-10T15:00:00Z');
    const quote = await adapter.getQuote('AAPL');
    expect(quote).toMatchObject({
      priceUsd: AAPL_QUOTE.c,
      updatedAtIso: '2026-01-09T00:00:00.000Z',
    });
  });

  it('fails when the session runs and Finnhub sent no previous close', async () => {
    const { adapter } = setup(() => jsonResponse({ ...AAPL_QUOTE, pc: 0 }), true);
    await expect(adapter.getQuote('AAPL')).rejects.toBeInstanceOf(UpstreamError);
  });

  it('keeps last prices without closesOnly', async () => {
    const { adapter } = setup();
    const quote = await adapter.getQuote('AAPL');
    expect(quote.priceUsd).toBe(AAPL_QUOTE.c);
    expect(quote.priceKind).toBeUndefined();
  });
});
