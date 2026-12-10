import { fetchJson, type FetchJsonInit } from '@/lib/api';

/**
 * The one REST read of the globe: `GET /api/rwa/screener` (CoinGecko `/rwas/markets`, apps/web
 * API.md "Market data"). Only the fields the globe reads are typed; everything else passes
 * through unchecked and is validated where it is read.
 */
export interface ScreenerRow {
  id: string;
  name?: string;
  symbol?: string;
  /** Logo URL (CoinGecko `large` image); validated with `httpsImageUrl` before use. */
  image?: unknown;
  tokenized_market_data?: {
    current_price?: unknown;
    price_change_percentage_24h?: unknown;
  } | null;
}

/** Matches the route's `Cache-Control` (FRONTEND.md §6: screener 60 s). */
export const SCREENER_STALE_MS = 60_000;

/** Largest page the BFF allows: the globe only needs its pinned stocks, which rank high. */
const SCREENER_PATH = '/api/rwa/screener?order=market_cap_desc&per_page=250';

export const globeKeys = {
  screener: ['rwa', 'screener', 'market_cap_desc', 250] as const,
  dots: ['globe', 'dots'] as const,
};

export function fetchScreener(init?: FetchJsonInit): Promise<ScreenerRow[]> {
  return fetchJson<ScreenerRow[]>(SCREENER_PATH, init);
}
