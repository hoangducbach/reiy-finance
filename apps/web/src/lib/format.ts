/**
 * Display formatters. All pure and locale-fixed (en-US) so server and client render the same
 * string. Negative numbers use the real minus sign (U+2212), as design-system.md §2.2 shows.
 */

const MINUS = '−';
const PLACEHOLDER = '—';

const usdFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** `1234.5` → `$1,234.50`, `-3` → `−$3.00`. Always two decimals so columns line up. */
export function formatUsd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return PLACEHOLDER;
  const formatted = usdFormatter.format(Math.abs(value));
  return isNegativeAfterRounding(value, 2) ? `${MINUS}${formatted}` : formatted;
}

/**
 * Percent points with a sign and one decimal: `1.09` → `+1.1%`, `-2` → `−2.0%`. A value that
 * rounds to zero shows as `0.0%`, without a sign.
 */
export function formatPct(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return PLACEHOLDER;
  const rounded = Math.round(Math.abs(value) * 10) / 10;
  const digits = rounded.toFixed(1);
  if (rounded === 0) return `${digits}%`;
  return `${value < 0 ? MINUS : '+'}${digits}%`;
}

const DECIMAL_PATTERN = /^(-?)(\d+)(?:\.(\d+))?$/;

/**
 * Formats a decimal token amount given as a string, without converting it to a float (amounts are
 * strings end to end, AGENTS.md invariant 1). Groups the integer part, cuts the fraction to
 * `maxDecimals` (rounding toward zero, so the UI never shows more than the wallet holds) and drops
 * trailing zeros: `"1234.5678901"` → `"1,234.56789"`.
 */
export function formatTokenAmount(amount: string, options: { maxDecimals?: number } = {}): string {
  const { maxDecimals = 6 } = options;
  const match = DECIMAL_PATTERN.exec(amount.trim());
  if (!match) throw new RangeError(`Not a decimal amount: "${amount}"`);

  const [, sign = '', integerDigits = '0', fractionDigits = ''] = match;
  const integer = integerDigits.replace(/^0+(?=\d)/, '');
  const fraction = fractionDigits.slice(0, Math.max(0, maxDecimals)).replace(/0+$/, '');
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const isZero = /^0*$/.test(integer) && fraction === '';

  return `${sign && !isZero ? MINUS : ''}${grouped}${fraction ? `.${fraction}` : ''}`;
}

/** Middle truncation for addresses and signatures: `Xsc9…qEh` (design-system.md §3). */
export function shortAddress(address: string, options: { head?: number; tail?: number } = {}) {
  const { head = 4, tail = 3 } = options;
  if (address.length <= head + tail + 1) return address;
  return `${address.slice(0, head)}…${address.slice(address.length - tail)}`;
}

/**
 * Compact age for "updated n ago" hints: `2 s ago`, `5 min ago`, `3 h ago`, `2 d ago`. Takes `now`
 * as an argument so callers and tests control the clock. Future times read as `just now`.
 */
export function relativeTime(from: Date | number, now: Date | number): string {
  const seconds = Math.floor((toMs(now) - toMs(from)) / 1000);
  if (seconds < 1) return 'just now';
  if (seconds < 60) return `${seconds} s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.floor(hours / 24)} d ago`;
}

function toMs(value: Date | number): number {
  return typeof value === 'number' ? value : value.getTime();
}

function isNegativeAfterRounding(value: number, decimals: number): boolean {
  const factor = 10 ** decimals;
  return value < 0 && Math.round(Math.abs(value) * factor) !== 0;
}
