import { describe, expect, it } from 'vitest';
import { checkSellAmount, percentOfBalance, SELL_AMOUNT_ERRORS } from './sell-amount';

describe('checkSellAmount', () => {
  it('accepts a decimal up to the balance', () => {
    expect(checkSellAmount(' 0.05 ', '0.0774')).toEqual({ ok: true, amount: '0.05' });
    expect(checkSellAmount('0.0774', '0.0774')).toEqual({ ok: true, amount: '0.0774' });
  });

  it('rejects empty, malformed, zero, too precise and above-balance amounts', () => {
    expect(checkSellAmount('', '1')).toEqual({ ok: false, error: SELL_AMOUNT_ERRORS.required });
    expect(checkSellAmount('1e3', '1')).toEqual({ ok: false, error: SELL_AMOUNT_ERRORS.format });
    expect(checkSellAmount('-1', '1')).toEqual({ ok: false, error: SELL_AMOUNT_ERRORS.format });
    expect(checkSellAmount('0.000', '1')).toEqual({ ok: false, error: SELL_AMOUNT_ERRORS.zero });
    expect(checkSellAmount('0.0000001', '1')).toEqual({
      ok: false,
      error: SELL_AMOUNT_ERRORS.decimals,
    });
    expect(checkSellAmount('0.0775', '0.0774')).toEqual({
      ok: false,
      error: SELL_AMOUNT_ERRORS.balance,
    });
  });

  it('leaves the cap to the BFF when the balance is unknown', () => {
    expect(checkSellAmount('5', null)).toEqual({ ok: true, amount: '5' });
  });
});

describe('percentOfBalance', () => {
  it('takes a share of the balance, rounded down to 6 places, without floats', () => {
    expect(percentOfBalance('0.0774', 25)).toBe('0.01935');
    expect(percentOfBalance('0.0774', 50)).toBe('0.0387');
    expect(percentOfBalance('12.5', 100)).toBe('12.5');
    expect(percentOfBalance('0.123456789', 100)).toBe('0.123456');
    expect(percentOfBalance('0.1', 33)).toBe('0.033');
  });

  it('is null for an unknown balance, a bad percent or a result of 0', () => {
    expect(percentOfBalance(null, 50)).toBeNull();
    expect(percentOfBalance('abc', 50)).toBeNull();
    expect(percentOfBalance('1', 0)).toBeNull();
    expect(percentOfBalance('1', 101)).toBeNull();
    expect(percentOfBalance('0.000001', 25)).toBeNull();
  });
});
