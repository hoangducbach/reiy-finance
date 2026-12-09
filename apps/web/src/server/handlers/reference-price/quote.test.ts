import type { ReferencePriceAdapter, ReferencePriceQuote } from '@reiy/core';
import { UpstreamError } from '@reiy/core';
import { InvalidSymbolError, SymbolNotFoundError } from '@reiy/reference-price';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { withErrorHandling } from '@/server/http';
import { handleReferencePrice } from './quote';

const QUOTE: ReferencePriceQuote = {
  symbol: 'NVDA',
  priceUsd: 180.25,
  session: 'REGULAR',
  updatedAtIso: '2026-12-09T15:00:00.000Z',
  sourceProvider: 'finnhub_mvp',
};

function setup() {
  const getQuote = vi.fn<ReferencePriceAdapter['getQuote']>().mockResolvedValue(QUOTE);
  const call = withErrorHandling((request: Request, params: { symbol: string }) =>
    handleReferencePrice(request, params, { referencePrice: { getQuote } }),
  );
  return { getQuote, call };
}

function get(symbol: string): Request {
  return new Request(`http://localhost/api/reference-price/${encodeURIComponent(symbol)}`);
}

async function readJson(response: Response) {
  return (await response.json()) as {
    data?: unknown;
    attribution?: string;
    error?: { code: string };
  };
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('handleReferencePrice', () => {
  it('returns the quote with a 15 s shared cache and no attribution', async () => {
    const { getQuote, call } = setup();
    const response = await call(get('nvda'), { symbol: 'nvda' });

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe(
      'public, s-maxage=15, stale-while-revalidate=15',
    );
    expect(await readJson(response)).toEqual({ data: QUOTE });
    // The adapter normalizes the symbol itself.
    expect(getQuote).toHaveBeenCalledWith('nvda');
  });

  it.each(['', 'X'.repeat(21)])('rejects symbol %j with 400 before the adapter', async (symbol) => {
    const { getQuote, call } = setup();
    const response = await call(get(symbol), { symbol });

    expect(response.status).toBe(400);
    expect((await readJson(response)).error?.code).toBe('BAD_REQUEST');
    expect(getQuote).not.toHaveBeenCalled();
  });

  it('maps InvalidSymbolError to 400', async () => {
    const { getQuote, call } = setup();
    getQuote.mockRejectedValue(new InvalidSymbolError('Invalid stock symbol "N1"'));
    const response = await call(get('N1'), { symbol: 'N1' });

    expect(response.status).toBe(400);
    expect((await readJson(response)).error?.code).toBe('BAD_REQUEST');
  });

  it('maps SymbolNotFoundError to 404', async () => {
    const { getQuote, call } = setup();
    getQuote.mockRejectedValue(new SymbolNotFoundError('ZZZZ', 'finnhub'));
    const response = await call(get('ZZZZ'), { symbol: 'ZZZZ' });

    expect(response.status).toBe(404);
    expect((await readJson(response)).error?.code).toBe('NOT_FOUND');
  });

  it('maps an upstream 429 to 429', async () => {
    const { getQuote, call } = setup();
    getQuote.mockRejectedValue(new UpstreamError('finnhub', 429, 'limit'));
    const response = await call(get('NVDA'), { symbol: 'NVDA' });

    expect(response.status).toBe(429);
    expect((await readJson(response)).error?.code).toBe('RATE_LIMITED');
  });
});
