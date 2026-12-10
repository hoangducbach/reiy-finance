import type { Command } from '@reiy/core';
import type { ScreenerRow } from './api';

/**
 * - `clear`: the feed offers this token as a buy, so it passed the Token2022SafetyGuard.
 * - `blocked`: the feed carries a safety alert for it.
 * - `unknown`: not in the feed; the guard still runs before any trade.
 */
export type MarketSafety = 'clear' | 'blocked' | 'unknown';

export interface MarketRow {
  assetId: string;
  name: string;
  /** Stock ticker, e.g. `NVDA`. */
  symbol: string;
  image: string | null;
  /** The feed's token for this asset, when there is one. */
  token: Command['token'] | null;
  priceUsd: number | null;
  /** Percent points vs the NYSE close (negative = discount), from the feed. */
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

/**
 * Joins the screener with the live feed: the screener gives every listed asset, the feed adds
 * the token, its live price, the gap to the NYSE close, liquidity and the safety verdict for the
 * assets it watches. A safety alert wins over a buy for the same asset.
 */
export function buildMarketRows(
  screener: readonly ScreenerRow[],
  commands: readonly Command[],
): MarketRow[] {
  const byAsset = new Map<string, Command>();
  for (const command of commands) {
    const known = byAsset.get(command.assetId);
    if (!known || command.type === 'safety_alert') byAsset.set(command.assetId, command);
  }

  const rows: MarketRow[] = [];
  const seen = new Set<string>();
  for (const row of screener) {
    if (!LISTED_TYPES.has(row.asset_type) || seen.has(row.id)) continue;
    seen.add(row.id);
    rows.push(toRow(row, byAsset.get(row.id) ?? null));
    if (rows.length === MAX_MARKET_ROWS) break;
  }
  // Feed assets the screener page did not hold (the devnet demo, a smaller asset) still show.
  for (const command of byAsset.values()) {
    if (seen.has(command.assetId)) continue;
    seen.add(command.assetId);
    rows.push(
      toRow(
        {
          id: command.assetId,
          asset_type: 'stock',
          name: command.assetName,
          symbol: '',
          image: command.assetImage,
        },
        command,
      ),
    );
  }
  return rows;
}

function toRow(row: ScreenerRow, command: Command | null): MarketRow {
  const screenerPrice = row.tokenized_market_data?.current_price;
  return {
    assetId: row.id,
    name: row.name,
    symbol: row.symbol ? row.symbol.toUpperCase() : (command?.token.symbol ?? ''),
    image: row.image ?? command?.assetImage ?? null,
    token: command?.token ?? null,
    priceUsd:
      command?.metrics.priceUsd ??
      (typeof screenerPrice === 'number' && Number.isFinite(screenerPrice) ? screenerPrice : null),
    premiumPct: command?.metrics.premiumPct ?? null,
    reserveUsd: command?.metrics.reserveUsd ?? null,
    safety: !command ? 'unknown' : command.type === 'safety_alert' ? 'blocked' : 'clear',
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
