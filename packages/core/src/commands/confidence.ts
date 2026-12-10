import {
  CONFIDENCE_RARE_SIGMA,
  CONFIDENCE_UNCOMMON_SIGMA,
  MAX_HISTORY_PREMIUM_ABS_PCT,
  MIN_CONFIDENCE_SESSIONS,
} from './constants.js';
import type { ReferenceClose, SignalConfidence, SignalConfidenceLevel } from './types.js';

/**
 * Signal confidence (spec §8.6): how unusual today's discount to the NYSE close is against the
 * token's own recent history. Pure statistics; the server loads the daily closes.
 */

/** Arithmetic mean; `NaN` for an empty list. */
export function mean(values: readonly number[]): number {
  if (values.length === 0) return Number.NaN;
  let sum = 0;
  for (const value of values) sum += value;
  return sum / values.length;
}

/** Sample standard deviation (n − 1); `NaN` below two values. */
export function sampleStdDev(values: readonly number[]): number {
  if (values.length < 2) return Number.NaN;
  const m = mean(values);
  let squares = 0;
  for (const value of values) squares += (value - m) ** 2;
  return Math.sqrt(squares / (values.length - 1));
}

/**
 * One premium (percent) per date on which both the token and the NYSE have a daily close:
 * `(tokenClose / nyseClose − 1) × 100`. The token's daily candle for UTC day `d` closes at
 * 00:00 UTC of `d + 1` (19:00 or 20:00 in New York), after the NYSE close of `d`, so each sample
 * is an after-hours price against that day's close: the same comparison the live command makes.
 *
 * Dates on or after `beforeDate` are dropped (today's candle is still open), as are samples whose
 * size is past {@link MAX_HISTORY_PREMIUM_ABS_PCT}: a stock split or a multiplier change makes
 * one side jump for a day, which is not a market discount. Returned oldest first.
 */
export function alignDailyPremiums(
  tokenCloses: readonly ReferenceClose[],
  nyseCloses: readonly ReferenceClose[],
  beforeDate: string,
): number[] {
  const nyseByDate = new Map<string, number>();
  for (const close of nyseCloses) {
    if (isPositiveFinite(close.closeUsd)) nyseByDate.set(close.date, close.closeUsd);
  }
  const tokenByDate = new Map<string, number>();
  for (const close of tokenCloses) {
    if (isPositiveFinite(close.closeUsd) && close.date < beforeDate) {
      tokenByDate.set(close.date, close.closeUsd);
    }
  }
  const premiums: number[] = [];
  for (const date of [...tokenByDate.keys()].sort()) {
    const nyse = nyseByDate.get(date);
    const token = tokenByDate.get(date);
    if (nyse === undefined || token === undefined) continue;
    const premium = (token / nyse - 1) * 100;
    if (Math.abs(premium) <= MAX_HISTORY_PREMIUM_ABS_PCT) premiums.push(premium);
  }
  return premiums;
}

/**
 * How unusual today's discount is. `sigma = (mean − today) / std`: how many standard deviations
 * deeper than usual the discount is (negative when it is shallower than usual). `percentile`:
 * the share of past sessions whose premium was above today's, so today's discount was deeper
 * than on that share of sessions.
 *
 * Levels: `rare` from {@link CONFIDENCE_RARE_SIGMA}σ, `uncommon` from
 * {@link CONFIDENCE_UNCOMMON_SIGMA}σ, otherwise `common`. Returns `null` with fewer than
 * {@link MIN_CONFIDENCE_SESSIONS} sessions or a flat history (no spread to measure against):
 * no confidence is better than an invented one.
 */
export function discountConfidence(
  todayPremiumPct: number | null | undefined,
  historyPremiumsPct: readonly number[] | null | undefined,
): SignalConfidence | null {
  if (typeof todayPremiumPct !== 'number' || !Number.isFinite(todayPremiumPct)) return null;
  const history = (historyPremiumsPct ?? []).filter(Number.isFinite);
  if (history.length < MIN_CONFIDENCE_SESSIONS) return null;
  const m = mean(history);
  const std = sampleStdDev(history);
  if (!(std > MIN_SPREAD_PCT)) return null;
  const sigma = (m - todayPremiumPct) / std;
  let deeper = 0;
  for (const premium of history) if (premium > todayPremiumPct) deeper += 1;
  return {
    level: confidenceLevel(sigma),
    sigma: round(sigma, 2),
    percentile: round((deeper / history.length) * 100, 1),
    sessions: history.length,
    meanPremiumPct: round(m, 3),
    stdPremiumPct: round(std, 3),
  };
}

export function confidenceLevel(sigma: number): SignalConfidenceLevel {
  if (sigma >= CONFIDENCE_RARE_SIGMA) return 'rare';
  if (sigma >= CONFIDENCE_UNCOMMON_SIGMA) return 'uncommon';
  return 'common';
}

/** Below this spread (percent points) the history is flat and a z-score means nothing. */
const MIN_SPREAD_PCT = 1e-6;

/** Rounded for display, so a float jitter in the last digit does not count as a change. */
function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function isPositiveFinite(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}
