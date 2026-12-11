import type { Cache } from '@reiy/cache';
import { describe, expect, it, vi } from 'vitest';
import { createCommercialAdapter } from './commercial.js';
import { createReferencePriceAdapter } from './factory.js';

const cache: Cache = {
  get: async () => null,
  set: async () => undefined,
  del: async () => undefined,
};

const finnhubQuote = { c: 100, d: 0, dp: 0, h: 100, l: 100, o: 100, pc: 100, t: 1_768_242_600 };

describe('createReferencePriceAdapter', () => {
  it('uses Finnhub when the commercial feed is off', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json(finnhubQuote));
    const adapter = createReferencePriceAdapter({
      useCommercialFeed: false,
      finnhubApiKey: 'finnhub-key',
      commercialApiKey: 'commercial-key',
      cache,
      fetch: fetchMock,
      now: () => new Date('2026-01-12T15:00:00Z'),
    });

    const quote = await adapter.getQuote('AAPL');
    expect(quote.sourceProvider).toBe('finnhub_mvp');
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('uses the commercial adapter when the commercial feed is on', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const adapter = createReferencePriceAdapter({
      useCommercialFeed: true,
      finnhubApiKey: 'finnhub-key',
      commercialApiKey: 'commercial-key',
      cache,
      fetch: fetchMock,
    });

    await expect(adapter.getQuote('AAPL')).rejects.toThrow(/not implemented/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uses Finnhub closes first and spares Marketstack when both keys are set', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json(finnhubQuote));
    const adapter = createReferencePriceAdapter({
      useCommercialFeed: false,
      marketstackApiKey: 'marketstack-key',
      finnhubApiKey: 'finnhub-key',
      cache,
      fetch: fetchMock,
      now: () => new Date('2026-01-12T23:00:00Z'),
    });

    const quote = await adapter.getQuote('AAPL');
    expect(quote.sourceProvider).toBe('finnhub_mvp');
    expect(quote.priceKind).toBe('eod_close');
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('finnhub.io');
  });

  it('falls back to Marketstack when Finnhub fails', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) =>
      String(input).includes('finnhub.io')
        ? new Response('limit', { status: 429 })
        : Response.json({
            data: [{ symbol: 'AAPL', close: 100, date: '2026-01-09T00:00:00+0000' }],
          }),
    );
    const adapter = createReferencePriceAdapter({
      useCommercialFeed: false,
      marketstackApiKey: 'marketstack-key',
      finnhubApiKey: 'finnhub-key',
      cache,
      fetch: fetchMock,
      now: () => new Date('2026-01-12T15:00:00Z'),
    });

    const quote = await adapter.getQuote('AAPL');
    expect(quote.sourceProvider).toBe('marketstack_eod');
    expect(quote.priceKind).toBe('eod_close');
  });

  it('uses Marketstack alone when only its key is set', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      Response.json({ data: [{ symbol: 'AAPL', close: 100, date: '2026-01-09T00:00:00+0000' }] }),
    );
    const adapter = createReferencePriceAdapter({
      useCommercialFeed: false,
      marketstackApiKey: 'marketstack-key',
      cache,
      fetch: fetchMock,
      now: () => new Date('2026-01-12T15:00:00Z'),
    });

    expect((await adapter.getQuote('AAPL')).sourceProvider).toBe('marketstack_eod');
  });

  it.each([undefined, '', '   '])('throws when neither MVP key is set (Finnhub %j)', (key) => {
    expect(() =>
      createReferencePriceAdapter({
        useCommercialFeed: false,
        marketstackApiKey: ' ',
        finnhubApiKey: key,
        cache,
      }),
    ).toThrow(/MARKETSTACK_API_KEY or FINNHUB_API_KEY is required/);
  });

  it.each([undefined, '', '   '])(
    'throws when COMMERCIAL_TRADFI_API_KEY is %j in commercial mode',
    (key) => {
      expect(() =>
        createReferencePriceAdapter({
          useCommercialFeed: true,
          finnhubApiKey: 'finnhub-key',
          commercialApiKey: key,
          cache,
        }),
      ).toThrow(/COMMERCIAL_TRADFI_API_KEY is required/);
    },
  );
});

describe('createCommercialAdapter', () => {
  it('names the provider in the not-implemented error and never leaks the key', async () => {
    const adapter = createCommercialAdapter({
      apiKey: 'commercial-secret',
      cache,
      provider: 'massive_stocks',
    });
    const error = await adapter.getQuote('AAPL').then(
      () => null,
      (e: unknown) => e,
    );

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toMatch(/massive_stocks.*not implemented/);
    expect((error as Error).message).not.toContain('commercial-secret');
  });
});
