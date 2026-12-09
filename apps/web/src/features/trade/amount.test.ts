import { describe, expect, it } from 'vitest';
import { AMOUNT_ERRORS, checkUsdcAmount, decimalToRaw, rawToDecimal } from './amount';

describe('checkUsdcAmount', () => {
  it('accepts decimal strings with up to 6 places and trims them', () => {
    expect(checkUsdcAmount(' 20 ')).toEqual({ ok: true, amount: '20', belowGaslessMinimum: false });
    expect(checkUsdcAmount('12.123456')).toEqual({
      ok: true,
      amount: '12.123456',
      belowGaslessMinimum: false,
    });
    expect(checkUsdcAmount('0.5')).toEqual({ ok: true, amount: '0.5', belowGaslessMinimum: true });
  });

  it('flags amounts under the gasless minimum without float math', () => {
    expect(checkUsdcAmount('9.999999')).toMatchObject({ ok: true, belowGaslessMinimum: true });
    expect(checkUsdcAmount('10')).toMatchObject({ ok: true, belowGaslessMinimum: false });
    expect(checkUsdcAmount('10.000000')).toMatchObject({ ok: true, belowGaslessMinimum: false });
    expect(checkUsdcAmount('010')).toMatchObject({ ok: true, belowGaslessMinimum: false });
  });

  it('rejects what the BFF rejects', () => {
    expect(checkUsdcAmount('')).toEqual({ ok: false, error: AMOUNT_ERRORS.required });
    expect(checkUsdcAmount('   ')).toEqual({ ok: false, error: AMOUNT_ERRORS.required });
    for (const bad of ['-5', '+5', '1e3', '1,000', '20.', '.5', 'abc', '$20', '1 0', 'Infinity']) {
      expect(checkUsdcAmount(bad)).toEqual({ ok: false, error: AMOUNT_ERRORS.format });
    }
    expect(checkUsdcAmount('0')).toEqual({ ok: false, error: AMOUNT_ERRORS.zero });
    expect(checkUsdcAmount('0.000000')).toEqual({ ok: false, error: AMOUNT_ERRORS.zero });
    expect(checkUsdcAmount('1.1234567')).toEqual({ ok: false, error: AMOUNT_ERRORS.decimals });
    expect(checkUsdcAmount('1'.repeat(65))).toEqual({ ok: false, error: AMOUNT_ERRORS.format });
  });
});

describe('decimalToRaw', () => {
  it('converts exactly', () => {
    expect(decimalToRaw('25.5', 6)).toBe(25_500_000n);
    expect(decimalToRaw('0.000001', 6)).toBe(1n);
    expect(decimalToRaw('123456789012345.123456', 6)).toBe(123_456_789_012_345_123_456n);
  });

  it('refuses more places than the token has', () => {
    expect(() => decimalToRaw('0.0000001', 6)).toThrow(RangeError);
    expect(() => decimalToRaw('-1', 6)).toThrow(RangeError);
  });
});

describe('rawToDecimal', () => {
  it('places the decimal point and drops trailing zeros', () => {
    expect(rawToDecimal('20000000', 6)).toBe('20');
    expect(rawToDecimal('20500000', 6)).toBe('20.5');
    expect(rawToDecimal('1500', 6)).toBe('0.0015');
    expect(rawToDecimal('0', 6)).toBe('0');
    expect(rawToDecimal('000123', 2)).toBe('1.23');
    expect(rawToDecimal('42', 0)).toBe('42');
  });

  it('keeps every digit of amounts past 2^53', () => {
    expect(rawToDecimal('18446744073709551615', 8)).toBe('184467440737.09551615');
  });

  it('rejects anything but a non-negative integer string', () => {
    expect(() => rawToDecimal('1.5', 6)).toThrow(RangeError);
    expect(() => rawToDecimal('-1', 6)).toThrow(RangeError);
    expect(() => rawToDecimal('', 6)).toThrow(RangeError);
    expect(() => rawToDecimal('1', -1)).toThrow(RangeError);
  });
});
