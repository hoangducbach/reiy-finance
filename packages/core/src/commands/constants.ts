import type { CommandFeedState } from './types.js';

/** Thresholds and limits of the Command Feed (spec §8.3). Percentages are in percent units. */

/** A buy command enters when the best token is at least this far below the NYSE close. */
export const BUY_ENTER_DISCOUNT_PCT = 0.8;
/** An active buy command stays while the discount is at least this. */
export const BUY_EXIT_DISCOUNT_PCT = 0.5;

/** Buy command thresholds (percent below the NYSE close): enter at or past `enterPct`, leave below `exitPct`. */
export interface BuyThresholds {
  enterPct: number;
  exitPct: number;
}

export const DEFAULT_BUY_THRESHOLDS: BuyThresholds = {
  enterPct: BUY_ENTER_DISCOUNT_PCT,
  exitPct: BUY_EXIT_DISCOUNT_PCT,
};

/**
 * Thresholds for a configured entry (BUY_ENTER_DISCOUNT_PCT). The exit keeps the default
 * proportion (0.5 / 0.8), so the hysteresis band scales with the entry and commands do not
 * flicker at a lower entry either.
 */
export function buyThresholdsFor(enterPct: number | null | undefined): BuyThresholds {
  if (enterPct === null || enterPct === undefined || !(enterPct > 0)) return DEFAULT_BUY_THRESHOLDS;
  const ratio = BUY_EXIT_DISCOUNT_PCT / BUY_ENTER_DISCOUNT_PCT;
  return { enterPct, exitPct: Math.round(enterPct * ratio * 10_000) / 10_000 };
}
/** An off-hours gap enters when the best token is at least this far from the close. */
export const OFF_HOURS_ENTER_PCT = 1.5;
/** An active off-hours gap stays while the gap is at least this. */
export const OFF_HOURS_EXIT_PCT = 1.0;
/** Tokens with a smaller DEX reserve are never the displayed (buyable) token. */
export const MIN_RESERVE_USD = 25_000;
export const MAX_FEED_COMMANDS = 5;
/** A command stays at least this long once shown, unless safety removes it. */
export const MIN_DISPLAY_MS = 10_000;
export const SUGGESTED_BUY_USD = '20';
/** Unrealized PnL from which a held token gets a take-profit command. */
export const TAKE_PROFIT_PCT = 5;
/**
 * Half-width of the Scaled UI multiplier guard window. Mirrors `MULTIPLIER_GUARD_WINDOW_SEC` in
 * `@reiy/solana`, which core cannot import: trading resumes this long after the effective time.
 */
export const MULTIPLIER_TRANSITION_WINDOW_SEC = 15 * 60;

/** Liquidity-aware sizing (spec §8.6): the suggested maximum buy keeps impact at most this. */
export const MAX_IMPACT_PCT = 0.5;

/** Signal confidence (spec §8.6): fewer aligned daily sessions than this give no confidence. */
export const MIN_CONFIDENCE_SESSIONS = 10;
/** A discount this many standard deviations deeper than usual is `rare`. */
export const CONFIDENCE_RARE_SIGMA = 2;
/** A discount this many standard deviations deeper than usual is `uncommon`. */
export const CONFIDENCE_UNCOMMON_SIGMA = 1;
/**
 * Daily premiums larger than this (either way) are dropped from the history: a split or a
 * multiplier change moves one side for a day, which is not a market discount.
 */
export const MAX_HISTORY_PREMIUM_ABS_PCT = 20;

export const EMPTY_COMMAND_FEED_STATE: CommandFeedState = { entries: [] };
