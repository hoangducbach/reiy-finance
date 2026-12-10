import { describe, expect, it, vi } from 'vitest';
import { fetchLandingStocks, LANDING_STOCKS_PATH } from './api';

describe('fetchLandingStocks', () => {
  it('keeps well-formed rows, uppercases tickers and drops non-https logos', async () => {
    const fetchFn = vi.fn(
      async (_input: RequestInfo | URL) =>
        new Response(
          JSON.stringify({
            data: [
              { id: 'nvidia', name: 'Nvidia', symbol: 'nvda', image: 'https://x.test/n.png' },
              { id: 'tesla', name: 'Tesla', symbol: 'tsla', image: 'http://x.test/t.png' },
              { id: 'broken', symbol: 'brk' },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    );
    const stocks = await fetchLandingStocks({ fetch: fetchFn as typeof fetch });
    expect(fetchFn.mock.calls[0]?.[0]).toBe(LANDING_STOCKS_PATH);
    expect(stocks).toEqual([
      { id: 'nvidia', name: 'Nvidia', symbol: 'NVDA', image: 'https://x.test/n.png' },
      { id: 'tesla', name: 'Tesla', symbol: 'TSLA', image: null },
    ]);
  });

  it('asks the screener for Solana-issued stocks only', () => {
    expect(LANDING_STOCKS_PATH).toContain('asset_type=stock');
    expect(LANDING_STOCKS_PATH).toContain('issuer=xstocks-ecosystem');
  });
});
