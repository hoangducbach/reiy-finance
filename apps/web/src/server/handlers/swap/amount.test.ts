import { describe, expect, it } from 'vitest';
import { decimalToRawUnits, fractionDigits, isExactAsNumber } from './amount';

describe('decimalToRawUnits', () => {
  it.each([
    ['25', 6, 25_000_000n],
    ['0.000001', 6, 1n],
    ['25.5', 6, 25_500_000n],
    ['25.123456', 6, 25_123_456n],
    ['0.1', 6, 100_000n],
    ['007.10', 6, 7_100_000n],
    ['18446744073709.551615', 6, 18_446_744_073_709_551_615n],
    ['1', 0, 1n],
    ['1.5', 8, 150_000_000n],
  ])('converts %s with %i decimals exactly', (amount, decimals, expected) => {
    expect(decimalToRawUnits(amount, decimals)).toBe(expected);
  });

  it('rejects more decimal places than the token has', () => {
    expect(() => decimalToRawUnits('25.1234567', 6)).toThrow(RangeError);
    expect(() => decimalToRawUnits('1.5', 0)).toThrow(RangeError);
  });

  it.each(['', '1e6', '-1', '+1', '1.', '.5', ' 1', '1,5', 'NaN', 'Infinity', '0x10'])(
    'rejects %j',
    (amount) => {
      expect(() => decimalToRawUnits(amount, 6)).toThrow(RangeError);
    },
  );
});

describe('fractionDigits', () => {
  it.each([
    ['25', 0],
    ['25.0', 1],
    ['0.000001', 6],
  ])('%s has %i places', (amount, places) => {
    expect(fractionDigits(amount)).toBe(places);
  });
});

describe('isExactAsNumber', () => {
  it.each(['1', '0.1', '1.50', '0000.25', '0.00000001', '123456789.12345678', '0'])(
    'accepts %s',
    (amount) => {
      expect(isExactAsNumber(amount)).toBe(true);
    },
  );

  it.each([
    // 17 significant digits: rounds to 0.3, which is larger than typed.
    '0.29999999999999999',
    '12345678901234567.8',
    '9007199254740993',
  ])('rejects %s, which a double cannot hold exactly', (amount) => {
    expect(isExactAsNumber(amount)).toBe(false);
  });

  it('rejects values that overflow to Infinity', () => {
    expect(isExactAsNumber('9'.repeat(400))).toBe(false);
  });
});
