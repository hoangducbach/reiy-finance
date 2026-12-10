import { httpsImageUrl } from '@reiy/core';
import { z } from 'zod';
import { fetchJson, type FetchJsonInit } from '@/lib/api';

/**
 * The logo cloud's stocks: the largest tokenized stocks by market cap from the xStocks issuer
 * (`GET /api/rwa/screener` → `/rwas/markets`), whose tokens live on Solana.
 */
export const LANDING_STOCKS_PATH =
  '/api/rwa/screener?asset_type=stock&issuer=xstocks-ecosystem&order=market_cap_desc&per_page=16';

/** Matches the screener route's `Cache-Control` (FRONTEND.md §6). */
export const LANDING_STOCKS_STALE_MS = 60_000;

export const landingKeys = {
  stocks: ['landing', 'stocks'] as const,
};

/** The issuers shown as pills, by CoinGecko issuer id (spec §3.3). */
export const LANDING_ISSUERS = [
  { id: 'xstocks-ecosystem', name: 'xStocks' },
  { id: 'ondo-tokenized-assets', name: 'Ondo' },
] as const;

export interface LandingStock {
  id: string;
  name: string;
  /** Stock ticker, e.g. `NVDA`. */
  symbol: string;
  /** Absolute https logo URL, or `null`. */
  image: string | null;
}

const marketItemSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  symbol: z.string().min(1),
  image: z.string().nullish(),
});

/** Screener rows reduced to what a pill shows; malformed rows are dropped, not fatal. */
export async function fetchLandingStocks(init?: FetchJsonInit): Promise<LandingStock[]> {
  const data = await fetchJson<unknown>(LANDING_STOCKS_PATH, init);
  if (!Array.isArray(data)) return [];
  const stocks: LandingStock[] = [];
  for (const row of data) {
    const parsed = marketItemSchema.safeParse(row);
    if (!parsed.success) continue;
    const { id, name, symbol, image } = parsed.data;
    stocks.push({ id, name, symbol: symbol.toUpperCase(), image: httpsImageUrl(image) });
  }
  return stocks;
}
