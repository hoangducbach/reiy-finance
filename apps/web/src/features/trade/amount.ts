/**
 * USDC amount rules for trades, mirroring the BFF (`POST /api/swap/quote` and
 * `POST /api/commands/prepare`, FRONTEND.md §8). Amounts are decimal strings end to end: every
 * check here is string or bigint math, never floats (AGENTS.md invariant 1).
 */

export const USDC_DECIMALS = 6;

/** Jupiter's automatic gasless needs about $10 or more from a USDC-only wallet (spec §4.2). */
export const GASLESS_MIN_USDC = '10';

/** The prefilled amount when a command suggests none (core `SUGGESTED_BUY_USD`). */
export const DEFAULT_BUY_USDC = '20';

/** The amount form's quick chips, in USDC (decimal strings, like everything typed in the field). */
export const QUICK_AMOUNTS_USDC = ['10', '20', '50', '100'] as const;

/** Same bound as the BFF schema: long enough for any real amount. */
const MAX_AMOUNT_LENGTH = 64;

/** Plain non-negative decimal: digits with an optional fraction. No sign, exponent or spaces. */
const DECIMAL_AMOUNT = /^\d+(?:\.\d+)?$/;

export type UsdcAmountCheck =
  | {
      ok: true;
      /** The trimmed amount, as sent to the BFF. */
      amount: string;
      /** Below the gasless minimum: still allowed, but the UI warns. */
      belowGaslessMinimum: boolean;
    }
  | { ok: false; error: string };

export const AMOUNT_ERRORS = {
  required: 'Enter an amount in USDC.',
  format: 'Enter a number such as 20 or 12.5.',
  zero: 'Enter an amount greater than 0.',
  decimals: 'USDC has at most 6 decimal places.',
} as const;

export const GASLESS_WARNING = 'Gas-free trades need about $10 or more.';

/** Validates a USDC amount the way the BFF does: decimal string, > 0, at most 6 decimals. */
export function checkUsdcAmount(input: string): UsdcAmountCheck {
  const amount = input.trim();
  if (amount === '') return { ok: false, error: AMOUNT_ERRORS.required };
  if (amount.length > MAX_AMOUNT_LENGTH || !DECIMAL_AMOUNT.test(amount)) {
    return { ok: false, error: AMOUNT_ERRORS.format };
  }
  if (!/[1-9]/.test(amount)) return { ok: false, error: AMOUNT_ERRORS.zero };
  if (fractionDigits(amount) > USDC_DECIMALS) return { ok: false, error: AMOUNT_ERRORS.decimals };
  return {
    ok: true,
    amount,
    belowGaslessMinimum:
      decimalToRaw(amount, USDC_DECIMALS) < decimalToRaw(GASLESS_MIN_USDC, USDC_DECIMALS),
  };
}

function fractionDigits(amount: string): number {
  const dot = amount.indexOf('.');
  return dot === -1 ? 0 : amount.length - dot - 1;
}

/**
 * Exact conversion of a decimal string with at most `decimals` places to raw base units.
 *
 * @throws RangeError for anything else.
 */
export function decimalToRaw(amount: string, decimals: number): bigint {
  if (!DECIMAL_AMOUNT.test(amount) || fractionDigits(amount) > decimals) {
    throw new RangeError(`Not a decimal with at most ${decimals} places: "${amount}"`);
  }
  const [integer = '0', fraction = ''] = amount.split('.');
  return BigInt(integer + fraction.padEnd(decimals, '0'));
}

const RAW_AMOUNT = /^\d+$/;

/**
 * Raw base units (an integer string, as Jupiter returns them) to a plain decimal string:
 * `rawToDecimal('20000000', 6)` → `'20'`, `rawToDecimal('1500', 6)` → `'0.0015'`.
 *
 * @throws RangeError when `raw` is not a non-negative integer string.
 */
export function rawToDecimal(raw: string, decimals: number): string {
  if (!RAW_AMOUNT.test(raw)) throw new RangeError(`Not a raw amount: "${raw}"`);
  if (!Number.isInteger(decimals) || decimals < 0) {
    throw new RangeError(`Invalid decimals: ${decimals}`);
  }
  const digits = raw.replace(/^0+(?=\d)/, '');
  if (decimals === 0) return digits;
  const padded = digits.padStart(decimals + 1, '0');
  const integer = padded.slice(0, padded.length - decimals);
  const fraction = padded.slice(padded.length - decimals).replace(/0+$/, '');
  return fraction ? `${integer}.${fraction}` : integer;
}
