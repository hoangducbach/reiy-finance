import type { Command } from '@reiy/core';
import type { ScreenerRow, WatchlistAsset, WatchlistToken } from './api';

/**
 * The Token2022SafetyGuard verdict for the row's token:
 * - `clear`: tradable.
 * - `blocked`: paused or inside the multiplier window (the feed may also carry an alert).
 * - `unknown`: not read yet, or the asset is not watched; the guard still runs before any trade.
 */
export type MarketSafety = 'clear' | 'blocked' | 'unknown';

export interface MarketRow {
  assetId: string;
  name: string;
  /** Stock ticker, e.g. `NVDA`. */
  symbol: string;
  image: string | null;
  /** The token the row shows for this asset, when there is one. */
  token: Command['token'] | null;
  priceUsd: number | null;
  /** Percent points vs the NYSE close (negative = discount). */
  premiumPct: number | null;
  reserveUsd: number | null;
  safety: MarketSafety;
}

export const MARKET_TABS = ['all', 'discount', 'premium', 'blocked'] as const;
export type MarketTab = (typeof MARKET_TABS)[number];

export const MARKET_TAB_LABELS: Record<MarketTab, string> = {
  all: 'All',
  discount: 'Discount',
  premium: 'Premium',
  blocked: 'Blocked',
};

/** Only stocks and ETFs have an NYSE close; the Command Deck watches nothing else (spec §8.2). */
const LISTED_TYPES = new Set(['stock', 'etf']);

/** At most this many rows; the table is virtualized only past it (it never is today). */
export const MAX_MARKET_ROWS = 50;

export interface MarketSources {
  /** The command hub's watchlist (`GET /api/rwa/watchlist`); wins when present. */
  watchlist?: readonly WatchlistAsset[] | null;
  /** Fallback while the watchlist is unavailable: screener rows without token data. */
  screener?: readonly ScreenerRow[] | null;
}

/**
 * Rows of the Markets view. The hub's watchlist gives every watched asset its token, price, gap
 * to the NYSE close, liquidity and safety; the live feed overrides them for the assets it has a
 * command for, since its pushes are newer (a safety alert wins over a buy for the same asset).
 * Without the watchlist, the screener's listed stocks and ETFs stand in. Feed assets neither
 * holds (the devnet demo) still show.
 */
export function buildMarketRows(sources: MarketSources, commands: readonly Command[]): MarketRow[] {
  const byAsset = new Map<string, Command>();
  for (const command of commands) {
    const known = byAsset.get(command.assetId);
    if (!known || command.type === 'safety_alert') byAsset.set(command.assetId, command);
  }

  const rows: MarketRow[] = [];
  const seen = new Set<string>();
  const add = (row: MarketRow): void => {
    seen.add(row.assetId);
    rows.push(row);
  };

  if (sources.watchlist) {
    for (const asset of sources.watchlist) {
      if (seen.has(asset.assetId)) continue;
      add(withCommand(watchlistRow(asset), byAsset.get(asset.assetId) ?? null));
      if (rows.length === MAX_MARKET_ROWS) break;
    }
  } else {
    for (const row of sources.screener ?? []) {
      if (!LISTED_TYPES.has(row.asset_type) || seen.has(row.id)) continue;
      add(withCommand(screenerRow(row), byAsset.get(row.id) ?? null));
      if (rows.length === MAX_MARKET_ROWS) break;
    }
  }

  for (const command of byAsset.values()) {
    if (seen.has(command.assetId)) continue;
    add(
      withCommand(
        {
          assetId: command.assetId,
          name: command.assetName,
          symbol: '',
          image: command.assetImage,
          token: null,
          priceUsd: null,
          premiumPct: null,
          reserveUsd: null,
          safety: 'unknown',
        },
        command,
      ),
    );
  }
  return rows;
}

function safetyOf(token: WatchlistToken): MarketSafety {
  if (token.safety === null) return 'unknown';
  return token.safety.tradable ? 'clear' : 'blocked';
}

/**
 * The token a row shows: the one the feed would pick, else a blocked one (so the block is
 * visible), else the deepest pool.
 */
export function rowToken(asset: WatchlistAsset): WatchlistToken | null {
  const display = asset.tokens.find((token) => token.mint === asset.displayMint);
  if (display) return display;
  const blocked = asset.tokens.find((token) => token.safety?.tradable === false);
  if (blocked) return blocked;
  let deepest: WatchlistToken | null = null;
  for (const token of asset.tokens) {
    if (deepest === null || (token.reserveUsd ?? -1) > (deepest.reserveUsd ?? -1)) deepest = token;
  }
  return deepest;
}

function watchlistRow(asset: WatchlistAsset): MarketRow {
  const token = rowToken(asset);
  return {
    assetId: asset.assetId,
    name: asset.assetName,
    symbol: asset.ticker.toUpperCase(),
    image: asset.assetImage,
    token: token && { mint: token.mint, symbol: token.symbol, issuerId: token.issuerId },
    priceUsd: token?.priceUsd ?? null,
    premiumPct: token?.premiumPct ?? null,
    reserveUsd: token?.reserveUsd ?? null,
    safety: token ? safetyOf(token) : 'unknown',
  };
}

function screenerRow(row: ScreenerRow): MarketRow {
  const price = row.tokenized_market_data?.current_price;
  return {
    assetId: row.id,
    name: row.name,
    symbol: row.symbol.toUpperCase(),
    image: row.image ?? null,
    token: null,
    priceUsd: typeof price === 'number' && Number.isFinite(price) ? price : null,
    premiumPct: null,
    reserveUsd: null,
    safety: 'unknown',
  };
}

/** The feed's pushed command is newer than any REST read, so its token and metrics win. */
function withCommand(row: MarketRow, command: Command | null): MarketRow {
  if (!command) return row;
  return {
    ...row,
    symbol: row.symbol || command.token.symbol,
    image: row.image ?? command.assetImage,
    token: command.token,
    priceUsd: command.metrics.priceUsd ?? row.priceUsd,
    premiumPct: command.metrics.premiumPct,
    reserveUsd: command.metrics.reserveUsd,
    safety: command.type === 'safety_alert' ? 'blocked' : 'clear',
  };
}

export function filterMarketRows(rows: readonly MarketRow[], tab: MarketTab): MarketRow[] {
  switch (tab) {
    case 'all':
      return [...rows];
    case 'discount':
      return rows.filter((row) => row.premiumPct !== null && row.premiumPct < 0);
    case 'premium':
      return rows.filter((row) => row.premiumPct !== null && row.premiumPct > 0);
    case 'blocked':
      return rows.filter((row) => row.safety === 'blocked');
  }
}
