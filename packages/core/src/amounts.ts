/** A non-negative decimal written as `numerator / 10^scale`. */
interface DecimalFraction {
  numerator: bigint;
  scale: number;
}

const DECIMAL_PATTERN = /^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/;

/**
 * Exact decimal value of the shortest string that round-trips to `value`
 * (what `String(value)` prints). This is the amount the user typed, so
 * `0.1` becomes exactly 1/10 instead of the binary float 0.1000000000000000055...
 */
function toDecimalFraction(value: number): DecimalFraction {
  const match = DECIMAL_PATTERN.exec(String(value));
  if (!match) {
    throw new RangeError('Expected a finite, non-negative number');
  }
  const [, integerPart = '', fractionPart = '', exponentPart = '0'] = match;
  const digits = BigInt(integerPart + fractionPart);
  const exponent = Number(exponentPart) - fractionPart.length;
  return exponent >= 0
    ? { numerator: digits * 10n ** BigInt(exponent), scale: 0 }
    : { numerator: digits, scale: -exponent };
}

export interface SafeSellAmountParams {
  /** Amount the user wants to sell, in UI units (already scaled by the multiplier). */
  desiredUiAmount: number;
  /** Actual on-chain token account balance in raw base units. */
  rawBalance: bigint;
  /** Mint decimals. */
  decimals: number;
  /** Active Scaled UI Amount multiplier (1 when the extension is absent). */
  activeMultiplier: number;
}

/**
 * Raw amount (atomic units) to send to the router when selling (spec §2.2):
 * `floor(desiredUiAmount / activeMultiplier * 10^decimals)`, capped at `rawBalance`.
 *
 * The division is done in exact integer arithmetic on the decimal values of
 * the inputs, so the result is always rounded down and never exceeds the true
 * value because of float error.
 *
 * @throws RangeError when an input is out of range.
 */
export function computeSafeSellRawAmount(params: SafeSellAmountParams): bigint {
  const { desiredUiAmount, rawBalance, decimals, activeMultiplier } = params;

  if (!Number.isFinite(desiredUiAmount) || desiredUiAmount < 0) {
    throw new RangeError('desiredUiAmount must be a finite, non-negative number');
  }
  if (!Number.isFinite(activeMultiplier) || activeMultiplier <= 0) {
    throw new RangeError('activeMultiplier must be a finite number greater than 0');
  }
  if (!Number.isSafeInteger(decimals) || decimals < 0) {
    throw new RangeError('decimals must be a non-negative integer');
  }
  if (rawBalance < 0n) {
    throw new RangeError('rawBalance must not be negative');
  }

  const amount = toDecimalFraction(desiredUiAmount);
  const multiplier = toDecimalFraction(activeMultiplier);

  // (a / 10^sa) / (m / 10^sm) * 10^d = a * 10^(sm + d) / (m * 10^sa)
  const numerator = amount.numerator * 10n ** BigInt(multiplier.scale + decimals);
  const denominator = multiplier.numerator * 10n ** BigInt(amount.scale);
  // Both operands are non-negative, so bigint division (truncation) is floor.
  const estimatedRaw = numerator / denominator;

  return estimatedRaw > rawBalance ? rawBalance : estimatedRaw;
}
