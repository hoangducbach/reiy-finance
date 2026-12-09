import { MULTIPLIER_TRANSITION_WINDOW_SEC } from './constants.js';

/**
 * Text templates of the Command Feed. Titles and explanations are built only here, so every
 * sentence is a fixed template filled with numbers from the same snapshot (spec §8.1).
 */

/** Percentage with one decimal, without sign: `0.8%`. Callers say above/below in words. */
export function formatPct(value: number): string {
  const text = Math.abs(value).toFixed(1);
  return `${text}%`;
}

/**
 * US dollars with two decimals, dropping `.00` on whole amounts so the suggested `$20` reads as
 * it is written on the button.
 */
export function formatUsd(amount: number | string): string {
  const value = typeof amount === 'string' ? Number(amount) : amount;
  if (!Number.isFinite(value)) throw new RangeError('USD amount must be a finite number');
  const fixed = value.toFixed(2);
  return `$${fixed.endsWith('.00') ? fixed.slice(0, -3) : fixed}`;
}

/** `HH:MM UTC` of an epoch-milliseconds time. */
export function formatUtcTime(epochMs: number): string {
  return `${new Date(epochMs).toISOString().slice(11, 16)} UTC`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Formats a `YYYY-MM-DD` trading date as "Dec 8" for consumer copy. The date is a calendar date,
 * so it is formatted without any time zone math. Anything else is returned unchanged.
 */
export function formatTradingDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  const month = match ? MONTHS[Number(match[2]) - 1] : undefined;
  if (!match || month === undefined) return isoDate;
  return `${month} ${Number(match[3])}`;
}

export function buyBelowReferenceTitle(p: {
  assetName: string;
  discountPct: number;
  referenceDate: string;
  tokenSymbol: string;
}): string {
  return `Buy ${p.assetName} ${formatPct(p.discountPct)} below the NYSE close of ${formatTradingDate(p.referenceDate)}, through ${p.tokenSymbol}`;
}

export function offHoursGapTitle(p: { assetName: string; premiumPct: number }): string {
  const direction = p.premiumPct >= 0 ? 'above' : 'below';
  return `${p.assetName} trades ${formatPct(p.premiumPct)} ${direction} its last NYSE close while the market is closed`;
}

export function pausedAlertTitle(tokenSymbol: string): string {
  return `${tokenSymbol} is paused by its issuer — trading is blocked`;
}

/**
 * The guard blocks trading while `|now - effective| <= window`, so trading resumes one window
 * after the effective time. Without the effective time the title says "shortly".
 */
export function multiplierAlertTitle(
  tokenSymbol: string,
  multiplierEffectiveAtSec?: number | null,
): string {
  const resumes =
    multiplierEffectiveAtSec != null && Number.isFinite(multiplierEffectiveAtSec)
      ? `at ${formatUtcTime((multiplierEffectiveAtSec + MULTIPLIER_TRANSITION_WINDOW_SEC) * 1000)}`
      : 'shortly';
  return `${tokenSymbol} is changing its share multiplier — trading resumes ${resumes}`;
}

/** For a blocked token whose report names no known reason. */
export function blockedAlertTitle(tokenSymbol: string): string {
  return `${tokenSymbol} failed the safety check — trading is blocked`;
}

export function takeProfitTitle(p: { assetName: string; pnlPct: number }): string {
  return `You are up ${formatPct(p.pnlPct)} on ${p.assetName} — sell half?`;
}

/**
 * Why `prepare` picked a token. `runnerUp` is the best other quoted token, or `null` when only
 * one token could be quoted.
 */
export function explainChoice(p: {
  assetName: string;
  amountUsd: string;
  chosenSymbol: string;
  runnerUp: { symbol: string; chosenAdvantagePct: number } | null;
}): string {
  const amount = formatUsd(p.amountUsd);
  if (p.runnerUp === null) {
    return `${p.chosenSymbol} is the only ${p.assetName} token quoted for ${amount} after fees.`;
  }
  if (formatPct(p.runnerUp.chosenAdvantagePct) === formatPct(0)) {
    return `${p.chosenSymbol} gives as many ${p.assetName} shares as ${p.runnerUp.symbol} for ${amount} after fees.`;
  }
  return `${p.chosenSymbol} gives ${formatPct(p.runnerUp.chosenAdvantagePct)} more ${p.assetName} shares than ${p.runnerUp.symbol} for ${amount} after fees.`;
}
