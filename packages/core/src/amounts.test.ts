import { describe, expect, it } from 'vitest';
import { computeSafeSellRawAmount } from './amounts.js';

const LARGE_BALANCE = 10n ** 30n;

function compute(
  desiredUiAmount: number,
  overrides: Partial<{ rawBalance: bigint; decimals: number; activeMultiplier: number }> = {},
): bigint {
  return computeSafeSellRawAmount({
    desiredUiAmount,
    rawBalance: LARGE_BALANCE,
    decimals: 9,
    activeMultiplier: 1,
    ...overrides,
  });
}

describe('computeSafeSellRawAmount', () => {
  it('converts a UI amount to raw units with multiplier 1', () => {
    expect(compute(1.5)).toBe(1_500_000_000n);
    expect(compute(2, { decimals: 6 })).toBe(2_000_000n);
  });

  it('divides by the active multiplier', () => {
    expect(compute(3, { activeMultiplier: 1.5 })).toBe(2_000_000_000n);
    expect(compute(10, { activeMultiplier: 2, decimals: 6 })).toBe(5_000_000n);
  });

  it('does not lose precision on decimal fractions such as 0.1', () => {
    // Float math gives 0.1 * 1e9 = 100000000.00000001 and 0.3 / 0.1 = 2.9999999999999996.
    expect(compute(0.1)).toBe(100_000_000n);
    expect(compute(0.3, { activeMultiplier: 0.1, decimals: 0 })).toBe(3n);
    expect(compute(1.005, { decimals: 3 })).toBe(1005n);
    expect(compute(0.07, { decimals: 2 })).toBe(7n);
  });

  it('rounds down when the result is not a whole raw unit', () => {
    expect(compute(1, { activeMultiplier: 3, decimals: 0 })).toBe(0n);
    expect(compute(10, { activeMultiplier: 3, decimals: 2 })).toBe(333n);
    expect(compute(0.123456789123, { decimals: 9 })).toBe(123_456_789n);
    expect(compute(2, { activeMultiplier: 1.0000001, decimals: 9 })).toBe(1_999_999_800n);
  });

  it('handles numbers printed in exponent notation', () => {
    expect(compute(1e-7)).toBe(100n);
    expect(compute(1e-10)).toBe(0n);
    expect(compute(2.5e21, { decimals: 0 })).toBe(2_500_000_000_000_000_000_000n);
    expect(compute(1, { activeMultiplier: 1e-7, decimals: 0 })).toBe(10_000_000n);
  });

  it('caps the result at the raw balance', () => {
    expect(compute(100, { rawBalance: 5_000_000_000n })).toBe(5_000_000_000n);
    expect(compute(1, { rawBalance: 1_000_000_000n })).toBe(1_000_000_000n);
    expect(compute(0.5, { rawBalance: 0n })).toBe(0n);
  });

  it('returns 0 for a zero amount', () => {
    expect(compute(0)).toBe(0n);
    expect(compute(-0)).toBe(0n);
  });

  it('supports zero decimals', () => {
    expect(compute(7.9, { decimals: 0 })).toBe(7n);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -1, -0.0001])(
    'throws RangeError for desiredUiAmount %s',
    (desiredUiAmount) => {
      expect(() => compute(desiredUiAmount)).toThrow(RangeError);
    },
  );

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])(
    'throws RangeError for activeMultiplier %s',
    (activeMultiplier) => {
      expect(() => compute(1, { activeMultiplier })).toThrow(RangeError);
    },
  );

  it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    'throws RangeError for decimals %s',
    (decimals) => {
      expect(() => compute(1, { decimals })).toThrow(RangeError);
    },
  );

  it('throws RangeError for a negative raw balance', () => {
    expect(() => compute(1, { rawBalance: -1n })).toThrow(RangeError);
  });
});
