import { fetchJson, type FetchJsonInit } from '@/lib/api';

/**
 * BFF calls behind the Command Deck (apps/web/API.md, "Market data"). Only the fields the deck
 * reads are typed; the BFF passes CoinGecko's bodies through.
 */

export type RwaAssetType = 'stock' | 'etf' | 'commodity';

/** One row of `GET /api/rwa/screener` (`/rwas/markets`). */
export interface ScreenerRow {
  id: string;
  asset_type: RwaAssetType | string;
  image?: string | null;
  name: string;
  symbol: string;
  tokenized_market_data?: {
    current_price?: number | null;
    market_cap?: number | null;
    price_change_percentage_24h?: number | null;
  } | null;
}

/** `GET /api/rwa/assets/{id}/chart` data: `[unixMillis, value]` points. */
export interface AssetChart {
  tokenized_prices?: number[][];
}

/** `GET /api/rwa/wallets/{address}/balances` data (`/onchain/wallets/{address}/balances`). */
export interface WalletBalancesData {
  attributes?: {
    total_value_usd?: string | null;
    balances?: WalletBalance[];
  };
}

export interface WalletBalance {
  address: string;
  name?: string | null;
  symbol?: string | null;
  balance?: string | null;
  value_usd?: string | null;
  price_usd?: string | null;
  h24_price_change_percentage?: string | null;
}

/** `GET /api/rwa/wallets/{address}/pnl` data. */
export interface WalletPnlData {
  attributes?: {
    total_realized_pnl_usd?: string | null;
    total_unrealized_pnl_usd?: string | null;
    token_stats?: {
      address: string;
      unrealized_pnl_usd?: string | null;
      realized_pnl_usd?: string | null;
    }[];
  };
}

/** `GET /api/rwa/watchlist` (the command hub's watchlist, API.md "Market data"). */
export interface WatchlistData {
  /** ISO time of the hub's last evaluation. */
  updatedAt: string;
  session: 'REGULAR' | 'PRE_MARKET' | 'AFTER_HOURS' | 'CLOSED';
  assets: WatchlistAsset[];
}

export interface WatchlistAsset {
  assetId: string;
  assetName: string;
  ticker: string;
  assetImage: string | null;
  reference: { closeUsd: number; date: string } | null;
  /** The token the feed would show for this asset; `null` when none is tradable and deep. */
  displayMint: string | null;
  tokens: WatchlistToken[];
}

export interface WatchlistToken {
  mint: string;
  symbol: string;
  issuerId: string | null;
  priceUsd: number | null;
  reserveUsd: number | null;
  /** Percent vs the NYSE close (negative = discount). */
  premiumPct: number | null;
  /** Token2022SafetyGuard verdict; `null` while unknown. */
  safety: {
    tradable: boolean;
    blockedReason: string | null;
    isPaused: boolean;
    inMultiplierTransitionWindow: boolean;
    isToken2022: boolean;
    permanentDelegate: string | null;
    transferHookProgramId: string | null;
  } | null;
}

/**
 * Matches the routes' `Cache-Control` (FRONTEND.md §6): screener 60 s, watchlist 15 s, wallets
 * never cached.
 */
export const SCREENER_STALE_MS = 60_000;
export const WATCHLIST_STALE_MS = 15_000;
/** A cold hub answers 503 with `Retry-After: 5`. */
export const WATCHLIST_RETRY_DELAY_MS = 5_000;
export const CHART_STALE_MS = 60_000;

/** The screener rows the Markets view asks for: the biggest tokenized assets first. */
export const SCREENER_PAGE_SIZE = 100;

export const deckKeys = {
  screener: () => ['rwa', 'screener', SCREENER_PAGE_SIZE] as const,
  watchlist: () => ['rwa', 'watchlist'] as const,
  chart: (assetId: string) => ['asset', assetId, 'chart', 1] as const,
};

export function fetchScreener(init?: FetchJsonInit): Promise<ScreenerRow[]> {
  return fetchJson<ScreenerRow[]>(
    `/api/rwa/screener?order=market_cap_desc&per_page=${SCREENER_PAGE_SIZE}`,
    init,
  );
}

export function fetchWatchlist(init?: FetchJsonInit): Promise<WatchlistData> {
  return fetchJson<WatchlistData>('/api/rwa/watchlist', init);
}

/** One day of the asset's tokenized price (CoinGecko aggregates its tokens). */
export function fetchAssetChart(assetId: string, init?: FetchJsonInit): Promise<AssetChart> {
  return fetchJson<AssetChart>(`/api/rwa/assets/${encodeURIComponent(assetId)}/chart?days=1`, init);
}

export function fetchWalletBalances(
  address: string,
  init?: FetchJsonInit,
): Promise<WalletBalancesData> {
  return fetchJson<WalletBalancesData>(
    `/api/rwa/wallets/${encodeURIComponent(address)}/balances`,
    init,
  );
}

export function fetchWalletPnl(address: string, init?: FetchJsonInit): Promise<WalletPnlData> {
  return fetchJson<WalletPnlData>(`/api/rwa/wallets/${encodeURIComponent(address)}/pnl`, init);
}
