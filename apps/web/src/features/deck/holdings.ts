import { isTradableAsset } from '@/features/trade/api';
import type { WatchlistAsset } from './api';
import type { MarketSafety } from './markets';
import type { Holding } from './wallet-summary';

/** One row of the Holdings view: the wallet's position joined with the watchlist's market data. */
export interface HoldingRow {
  mint: string;
  /** Token symbol as the wallet reports it, e.g. `NVDAx`. */
  symbol: string;
  /** The stock's name when the token is listed, else the token's own name. */
  name: string;
  /** CoinGecko RWA id, or `null` for a token Reiy does not list (no trading from Holdings). */
  assetId: string | null;
  image: string | null;
  issuerId: string | null;
  /** Decimal string from CoinGecko; display and sell presets only, never maths on floats. */
  balance: string | null;
  valueUsd: number | null;
  /** Live token price from the watchlist, else value ÷ balance for display. */
  priceUsd: number | null;
  unrealizedPnlUsd: number | null;
  /** Unrealized PnL as percent of cost (value − PnL), `null` when it cannot be told. */
  unrealizedPnlPct: number | null;
  /** Percent vs the NYSE close (negative = discount). */
  premiumPct: number | null;
  safety: MarketSafety;
  /** Listed, not the devnet demo, and not blocked by the safety guard: Buy and Sell are offered. */
  tradable: boolean;
}

/** Display only: a price from a decimal-string balance and a USD value. */
function impliedPrice(valueUsd: number | null, balance: string | null): number | null {
  if (valueUsd === null || balance === null) return null;
  const units = Number(balance);
  return Number.isFinite(units) && units > 0 ? valueUsd / units : null;
}

function pnlPct(valueUsd: number | null, pnl: number | null): number | null {
  if (valueUsd === null || pnl === null) return null;
  const cost = valueUsd - pnl;
  return cost > 0 ? (pnl / cost) * 100 : null;
}

/**
 * Rows of the Holdings view, largest position first (the wallet summary's order). A held token is
 * matched to its stock by mint across every token of the watchlist, so xStocks and Ondo positions
 * of the same stock both find it.
 */
export function buildHoldingRows(
  holdings: readonly Holding[],
  watchlist: readonly WatchlistAsset[] | null | undefined,
): HoldingRow[] {
  const byMint = new Map<string, { asset: WatchlistAsset; index: number }>();
  for (const asset of watchlist ?? []) {
    asset.tokens.forEach((token, index) => byMint.set(token.mint, { asset, index }));
  }
  return holdings.map((holding) => {
    const match = byMint.get(holding.mint);
    const token = match ? match.asset.tokens[match.index] : undefined;
    const safety: MarketSafety =
      !token || token.safety === null ? 'unknown' : token.safety.tradable ? 'clear' : 'blocked';
    const assetId = match?.asset.assetId ?? null;
    return {
      mint: holding.mint,
      symbol: token?.symbol ?? holding.symbol,
      name: match?.asset.assetName ?? holding.name,
      assetId,
      image: match?.asset.assetImage ?? null,
      issuerId: token?.issuerId ?? null,
      balance: holding.balance,
      valueUsd: holding.valueUsd,
      priceUsd: token?.priceUsd ?? impliedPrice(holding.valueUsd, holding.balance),
      unrealizedPnlUsd: holding.unrealizedPnlUsd,
      unrealizedPnlPct: pnlPct(holding.valueUsd, holding.unrealizedPnlUsd),
      premiumPct: token?.premiumPct ?? null,
      safety,
      // The safety guard blocks buys and sells alike (409 TRADE_BLOCKED), so neither is offered.
      tradable: assetId !== null && isTradableAsset(assetId) && safety !== 'blocked',
    };
  });
}
