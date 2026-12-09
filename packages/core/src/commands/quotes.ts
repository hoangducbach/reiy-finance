/** Picking the token that yields the most shares in `prepare` (spec §8.4). */

export interface QuoteCandidate {
  mint: string;
  /** Jupiter `outAmount`: raw base units as an integer string. */
  outRawAmount: string;
  decimals: number;
  /** Active Scaled UI multiplier (1 without the extension). */
  activeMultiplier: number;
}

export type ScoredQuote<T extends QuoteCandidate> = T & {
  /** Shares out (`outRaw / 10^decimals * activeMultiplier`), rounded down, as a decimal string. */
  shares: string;
  /**
   * How many percent more shares the chosen candidate gives than this one: 0 for the chosen
   * candidate, `null` when this candidate gives no shares.
   */
  chosenAdvantagePct: number | null;
};

export interface QuoteChoice<T extends QuoteCandidate> {
  chosen: ScoredQuote<T>;
  /** Every candidate in input order, the chosen one included. */
  candidates: ScoredQuote<T>[];
}

/**
 * The multiplier is an f64 on chain, so it is not exact in decimal either. It is fixed to this
 * many decimal places, and everything else is integer math: the raw amounts (which can exceed
 * 2^53) never pass through a float, and equal quotes compare exactly equal. Twelve places is far
 * below any share difference worth showing, so the ranking cannot change from the rounding.
 */
const MULTIPLIER_SCALE_DIGITS = 12;
const PCT_PRECISION = 10n ** 9n;
const RAW_AMOUNT = /^\d+$/;

/**
 * Returns the candidate with the most shares after fees, normalised by decimals and active
 * multiplier. Ties go to the first candidate.
 *
 * @throws RangeError for an empty list or a malformed candidate.
 */
export function chooseBestQuote<T extends QuoteCandidate>(
  candidates: readonly T[],
): QuoteChoice<T> {
  if (candidates.length === 0) throw new RangeError('chooseBestQuote needs at least one candidate');
  const maxDecimals = Math.max(...candidates.map((c) => validDecimals(c.decimals)));
  // shares * 10^(maxDecimals + MULTIPLIER_SCALE_DIGITS), exact for every candidate.
  const scaled = candidates.map((c) => {
    if (!RAW_AMOUNT.test(c.outRawAmount)) {
      throw new RangeError('outRawAmount must be a non-negative integer string');
    }
    return (
      BigInt(c.outRawAmount) *
      10n ** BigInt(maxDecimals - c.decimals) *
      scaledMultiplier(c.activeMultiplier)
    );
  });

  let bestIndex = 0;
  scaled.forEach((value, index) => {
    if (value > (scaled[bestIndex] ?? 0n)) bestIndex = index;
  });
  const best = scaled[bestIndex] ?? 0n;
  const totalDigits = maxDecimals + MULTIPLIER_SCALE_DIGITS;

  const scored = candidates.map((candidate, index) => {
    const value = scaled[index] ?? 0n;
    return {
      ...candidate,
      // Show at most the token's own decimals, rounded down.
      shares: formatDecimal(
        value / 10n ** BigInt(totalDigits - candidate.decimals),
        candidate.decimals,
      ),
      chosenAdvantagePct:
        value === 0n ? null : Number(((best - value) * 100n * PCT_PRECISION) / value) / 1e9,
    };
  });
  const chosen = scored[bestIndex];
  if (chosen === undefined) throw new RangeError('chooseBestQuote lost its best candidate');
  return { chosen, candidates: scored };
}

function validDecimals(decimals: number): number {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 255) {
    throw new RangeError('decimals must be an integer from 0 to 255');
  }
  return decimals;
}

function scaledMultiplier(multiplier: number): bigint {
  if (!Number.isFinite(multiplier) || multiplier <= 0) {
    throw new RangeError('activeMultiplier must be a positive finite number');
  }
  return BigInt(Math.round(multiplier * 10 ** MULTIPLIER_SCALE_DIGITS));
}

/** `value / 10^decimals` as a decimal string without trailing zeros. */
function formatDecimal(value: bigint, decimals: number): string {
  if (decimals === 0) return value.toString();
  const digits = value.toString().padStart(decimals + 1, '0');
  const whole = digits.slice(0, -decimals);
  const fraction = digits.slice(-decimals).replace(/0+$/, '');
  return fraction === '' ? whole : `${whole}.${fraction}`;
}
