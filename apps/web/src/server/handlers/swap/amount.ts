/** Largest raw amount an SPL token account can hold (u64). */
export const U64_MAX = 18_446_744_073_709_551_615n;

/** USDC on Solana has 6 decimals. */
export const USDC_DECIMALS = 6;

/** Plain non-negative decimal: digits with an optional fraction. No sign, exponent or spaces. */
export const DECIMAL_AMOUNT = /^\d+(?:\.\d+)?$/;

/** Float-printed decimals may also carry an exponent, e.g. `1e-7`. */
const FLOAT_STRING = /^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/;

/** Number of digits after the decimal point of a {@link DECIMAL_AMOUNT} string. */
export function fractionDigits(amount: string): number {
  const dot = amount.indexOf('.');
  return dot === -1 ? 0 : amount.length - dot - 1;
}

/**
 * Exact conversion of a {@link DECIMAL_AMOUNT} string to raw base units with string and bigint
 * math only (`"25.5"` with 6 decimals is `25500000n`). Never rounds.
 *
 * @throws RangeError when `amount` is not a plain decimal or has more than `decimals` places.
 */
export function decimalToRawUnits(amount: string, decimals: number): bigint {
  if (!DECIMAL_AMOUNT.test(amount)) {
    throw new RangeError('amount must be a plain decimal string');
  }
  const [integer = '', fraction = ''] = amount.split('.');
  if (fraction.length > decimals) {
    throw new RangeError(`amount has more than ${decimals} decimal places`);
  }
  return BigInt(integer + fraction.padEnd(decimals, '0'));
}

/** `digits * 10^exponent` with no trailing zeros in `digits` (zero is `0 * 10^0`). */
interface NormalizedDecimal {
  digits: bigint;
  exponent: number;
}

function normalize(value: string): NormalizedDecimal | null {
  const match = FLOAT_STRING.exec(value);
  if (!match) return null;
  const [, integer = '', fraction = '', exponent = '0'] = match;
  let digits = BigInt(integer + fraction);
  let exp = Number(exponent) - fraction.length;
  if (digits === 0n) return { digits: 0n, exponent: 0 };
  while (digits % 10n === 0n) {
    digits /= 10n;
    exp += 1;
  }
  return { digits, exponent: exp };
}

/**
 * True when `Number(amount)` prints back as exactly the decimal value of `amount`.
 *
 * `computeSafeSellRawAmount` takes a `number` and works on the decimal value of `String(value)`.
 * When an amount has more significant digits than a double keeps, that value can be rounded
 * up, so the sell would be larger than what the user typed. Such amounts must be rejected.
 */
export function isExactAsNumber(amount: string): boolean {
  const value = Number(amount);
  if (!Number.isFinite(value)) return false;
  const typed = normalize(amount);
  const printed = normalize(String(value));
  return (
    typed !== null &&
    printed !== null &&
    typed.digits === printed.digits &&
    typed.exponent === printed.exponent
  );
}
