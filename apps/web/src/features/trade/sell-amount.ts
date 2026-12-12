/**
 * Token amount rules for sells from Holdings. Amounts stay decimal strings; every comparison is
 * bigint math on scaled integers, never floats (AGENTS.md invariant 1). The BFF still computes the
 * raw amount from the on-chain balance and caps it there (`computeSafeSellRawAmount`), so these
 * checks only keep obviously wrong orders from being requested.
 */

/**
 * Fraction digits a sell amount may carry. Every listed issuer's mint has at least this many
 * (xStocks 8, Ondo 9), so the BFF never rejects a preset for having too many places.
 */
export const SELL_MAX_DECIMALS = 6;

/** The sell form's quick picks, as percent of the balance. */
export const SELL_PERCENTS = [25, 50, 75, 100] as const;

const DECIMAL = /^\d+(?:\.\d+)?$/;

export const SELL_AMOUNT_ERRORS = {
  required: 'Enter how many to sell.',
  format: 'Enter a number such as 0.5 or 2.',
  zero: 'Enter an amount greater than 0.',
  decimals: `Use at most ${SELL_MAX_DECIMALS} decimal places.`,
  balance: 'That is more than you hold.',
} as const;

export type SellAmountCheck = { ok: true; amount: string } | { ok: false; error: string };

function fractionDigits(value: string): number {
  const dot = value.indexOf('.');
  return dot === -1 ? 0 : value.length - dot - 1;
}

/** `value` as an integer scaled by 10^`scale`; `value` has at most `scale` fraction digits. */
function scaled(value: string, scale: number): bigint {
  const [integer = '0', fraction = ''] = value.split('.');
  return BigInt(integer + fraction.padEnd(scale, '0'));
}

/** The scaled integer back to a decimal string without trailing zeros. */
function unscaled(value: bigint, scale: number): string {
  const digits = value.toString().padStart(scale + 1, '0');
  const integer = digits.slice(0, digits.length - scale);
  const fraction = digits.slice(digits.length - scale).replace(/0+$/, '');
  return fraction ? `${integer}.${fraction}` : integer;
}

/** A balance as CoinGecko reports it, or null when it is not a plain decimal. */
function balanceOf(balance: string | null | undefined): string | null {
  const value = balance?.trim();
  return value && DECIMAL.test(value) ? value : null;
}

/**
 * Validates a sell amount: a plain decimal above 0 with at most {@link SELL_MAX_DECIMALS} places,
 * and no more than the known balance (an unknown balance is left to the BFF).
 */
export function checkSellAmount(
  input: string,
  balance: string | null | undefined,
): SellAmountCheck {
  const amount = input.trim();
  if (amount === '') return { ok: false, error: SELL_AMOUNT_ERRORS.required };
  if (amount.length > 64 || !DECIMAL.test(amount)) {
    return { ok: false, error: SELL_AMOUNT_ERRORS.format };
  }
  if (!/[1-9]/.test(amount)) return { ok: false, error: SELL_AMOUNT_ERRORS.zero };
  if (fractionDigits(amount) > SELL_MAX_DECIMALS) {
    return { ok: false, error: SELL_AMOUNT_ERRORS.decimals };
  }
  const held = balanceOf(balance);
  if (held !== null) {
    const scale = Math.max(fractionDigits(amount), fractionDigits(held));
    if (scaled(amount, scale) > scaled(held, scale)) {
      return { ok: false, error: SELL_AMOUNT_ERRORS.balance };
    }
  }
  return { ok: true, amount };
}

/**
 * `percent` of the balance, rounded down to {@link SELL_MAX_DECIMALS} places, or null when the
 * balance is unknown or the result is 0. 100% rounds down too: the dust left is below one
 * millionth of a share, and the BFF caps a sell at the on-chain balance anyway.
 */
export function percentOfBalance(
  balance: string | null | undefined,
  percent: number,
): string | null {
  const held = balanceOf(balance);
  if (held === null || !Number.isInteger(percent) || percent <= 0 || percent > 100) return null;
  const scale = Math.max(fractionDigits(held), SELL_MAX_DECIMALS);
  const part = (scaled(held, scale) * BigInt(percent)) / 100n;
  const drop = 10n ** BigInt(scale - SELL_MAX_DECIMALS);
  const rounded = (part / drop) * drop;
  return rounded === 0n ? null : unscaled(rounded / drop, SELL_MAX_DECIMALS);
}
