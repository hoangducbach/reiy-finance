import type { MarketSessionState } from '@reiy/core';
import { formatTokenAmount } from '@/lib/format';

/**
 * Display helpers shared by the Command Feed and the asset sheet. Pure and locale-fixed (en-US),
 * like `@/lib/format`, so server and client render the same string.
 */

const PLACEHOLDER = '—';

const compactUsdFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  notation: 'compact',
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

/** DEX reserves and other large sums: `5000000` → `$5.0M`, `25400` → `$25.4K`. */
export function formatCompactUsd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value) || value < 0) {
    return PLACEHOLDER;
  }
  return compactUsdFormatter.format(value);
}

const closeDateFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * NYSE close dates arrive as `YYYY-MM-DD` with no time zone. Reading them as UTC keeps the day
 * from shifting in the browser's zone: `2026-12-08` → `Dec 8`.
 */
export function formatCloseDate(isoDate: string | null | undefined): string | null {
  const match = isoDate ? ISO_DATE.exec(isoDate) : null;
  if (!match) return null;
  const [, year, month, day] = match;
  const time = Date.UTC(Number(year), Number(month) - 1, Number(day));
  return Number.isNaN(time) ? null : closeDateFormatter.format(time);
}

/** Scaled UI multiplier for "1 token = {m} shares": at most 6 significant digits, no exponent. */
export function formatMultiplier(multiplier: number): string {
  if (!Number.isFinite(multiplier)) return PLACEHOLDER;
  return String(Number(multiplier.toPrecision(6)));
}

const SESSION_LABELS: Record<MarketSessionState, string> = {
  REGULAR: 'NYSE open',
  PRE_MARKET: 'Pre-market',
  AFTER_HOURS: 'After hours',
  CLOSED: 'NYSE closed',
};

export function sessionLabel(session: MarketSessionState): string {
  return SESSION_LABELS[session];
}

/**
 * A decimal-string USD amount from the BFF (`suggestedAmountUsd`), without float math:
 * `"20"` → `$20`, `"12.5"` → `$12.5`. Returns null when the string is not a decimal.
 */
export function formatUsdAmount(amount: string | null | undefined): string | null {
  if (!amount) return null;
  try {
    return `$${formatTokenAmount(amount, { maxDecimals: 2 })}`;
  } catch {
    return null;
  }
}

/**
 * A premium vs the close as words, for places where it is a fact rather than a price move (a
 * buy command's discount): `-1.04` → `1.0% below`, `0.4` → `0.4% above`, `0.02` → `at`.
 */
export function formatPremiumRelative(premiumPct: number | null | undefined): string | null {
  if (premiumPct === null || premiumPct === undefined || !Number.isFinite(premiumPct)) return null;
  const rounded = Math.round(Math.abs(premiumPct) * 10) / 10;
  if (rounded === 0) return 'at';
  return `${rounded.toFixed(1)}% ${premiumPct < 0 ? 'below' : 'above'}`;
}
