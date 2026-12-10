import { MAX_IMPACT_PCT } from './constants.js';

/**
 * Liquidity-aware sizing (spec §8.6). A cheap estimate from the token's DEX reserve, with no extra
 * Jupiter call.
 *
 * Model: one constant-product pool (x·y = k) holding the token's whole reserve `R` (USD), half of
 * it on the USDC side (`X = R / 2`, which is what a 50/50 constant-product pool holds at its spot
 * price). Buying with `x` USD returns `Y·x / (X + x)` tokens instead of the `x / P = Y·x / X` the
 * spot price `P = X / Y` promises, so the share of the output lost to price impact is
 *
 *     impact(x) = 1 − X / (X + x) = x / (R/2 + x)
 *
 * and the largest order whose impact stays at most `I` is
 *
 *     x_max = I · (R/2) / (1 − I).
 *
 * Splitting an order across several constant-product pools at the same price (what Jupiter's
 * router does) behaves like one pool with their summed reserves, so the total reserve is the
 * right input. Limits: concentrated-liquidity pools (Orca Whirlpools, Meteora DLMM, Raydium CLMM)
 * hold their liquidity near the price, so small orders usually fill better and large ones can run
 * out of range; RFQ market makers (JupiterZ) quote outside the pools; pool fees are not included;
 * reserves paired with SOL add a hop. It is an estimate to size an order, not a quote: the
 * Jupiter quote at `prepare` stays the number the user signs.
 */

/** Price impact in percent of a buy of `sizeUsd`, or `null` without a usable reserve. */
export function estimateBuyImpactPct(
  sizeUsd: number,
  reserveUsd: number | null | undefined,
): number | null {
  if (!isPositiveFinite(reserveUsd) || !Number.isFinite(sizeUsd) || sizeUsd < 0) return null;
  return (sizeUsd / (reserveUsd / 2 + sizeUsd)) * 100;
}

/**
 * The largest buy in USD whose estimated impact is at most `maxImpactPct`, rounded down to a
 * friendly step ({@link floorFriendlyUsd}); `null` without a usable reserve.
 */
export function maxSizeForImpactUsd(
  reserveUsd: number | null | undefined,
  maxImpactPct: number = MAX_IMPACT_PCT,
): number | null {
  if (!isPositiveFinite(reserveUsd)) return null;
  if (!(maxImpactPct > 0 && maxImpactPct < 100)) return null;
  const impact = maxImpactPct / 100;
  return floorFriendlyUsd((impact * (reserveUsd / 2)) / (1 - impact));
}

/**
 * Rounds a USD size down to two significant digits (`3,247.9` → `3,200`, `62.8` → `62`), and to
 * whole dollars below $100. Down, never up: the rounded size keeps the impact under the cap.
 */
export function floorFriendlyUsd(value: number): number {
  if (!Number.isFinite(value) || value < 1) return 0;
  const step = value < 100 ? 1 : 10 ** (Math.floor(Math.log10(value)) - 1);
  // The small nudge keeps an exact multiple (3200 computed as 3199.9999…) on its own step.
  return Math.floor(value / step + 1e-9) * step;
}

function isPositiveFinite(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}
