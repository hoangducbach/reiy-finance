/** Estimated profit or loss of a sale, in USD and percent of the sold part's cost. */
export interface SellPnl {
  usd: number;
  pct: number;
}

/**
 * The profit or loss a sale would realize: USDC received minus the sold share of the position's
 * cost (value − unrealized PnL, CoinGecko's average-cost basis). Display only, so floats are fine
 * here (AGENTS.md invariant 1 covers token amounts sent on chain, not labels). `null` when any
 * input is unknown or not positive.
 */
export function estimateSellPnl(input: {
  /** USDC the quote returns. */
  proceedsUsd: number;
  /** Shares sold, as a decimal string. */
  soldShares: string;
  /** Shares held before the sale, as a decimal string. */
  balance: string | null | undefined;
  /** Cost of the whole held balance, in USD. */
  costBasisUsd: number | null | undefined;
}): SellPnl | null {
  const sold = Number(input.soldShares);
  const held = Number(input.balance);
  const cost = input.costBasisUsd;
  if (
    !Number.isFinite(input.proceedsUsd) ||
    !Number.isFinite(sold) ||
    !Number.isFinite(held) ||
    cost === null ||
    cost === undefined ||
    !Number.isFinite(cost) ||
    sold <= 0 ||
    held <= 0 ||
    cost <= 0
  ) {
    return null;
  }
  const soldCost = cost * Math.min(1, sold / held);
  const usd = input.proceedsUsd - soldCost;
  return { usd, pct: (usd / soldCost) * 100 };
}

/** Cost of a position from its value and unrealized PnL, or `null` when it cannot be told. */
export function costBasisOf(
  valueUsd: number | null,
  unrealizedPnlUsd: number | null,
): number | null {
  if (valueUsd === null || unrealizedPnlUsd === null) return null;
  const cost = valueUsd - unrealizedPnlUsd;
  return cost > 0 ? cost : null;
}
