import { describe, expect, it } from 'vitest';
import { ApiError } from '@/server/http';
import { MAX_ACTION_USDC_AMOUNT, formatUsdcAmount, parseUsdcAmount } from './amount';

describe('parseUsdcAmount', () => {
  it.each([
    ['25', 25_000_000n],
    ['100', 100_000_000n],
    ['0.1', 100_000n],
    ['0.000001', 1n],
    ['12.345678', 12_345_678n],
    ['007.50', 7_500_000n],
    ['10000', 10_000_000_000n],
    ['10000.000000', 10_000_000_000n],
  ])('parses %s exactly to %s raw units', (input, raw) => {
    expect(parseUsdcAmount(input)).toBe(raw);
  });

  it.each([
    [null, 'Missing amount'],
    [undefined, 'Missing amount'],
    ['', 'Missing amount'],
    ['0', 'greater than 0'],
    ['0.000000', 'greater than 0'],
    ['-5', 'at most 6 decimals'],
    ['+5', 'at most 6 decimals'],
    ['1.1234567', 'at most 6 decimals'],
    ['1e3', 'at most 6 decimals'],
    ['1E3', 'at most 6 decimals'],
    [' 5', 'at most 6 decimals'],
    ['5.', 'at most 6 decimals'],
    ['.5', 'at most 6 decimals'],
    ['1,000', 'at most 6 decimals'],
    ['abc', 'at most 6 decimals'],
    ['Infinity', 'at most 6 decimals'],
    ['0x10', 'at most 6 decimals'],
    ['10000.000001', 'at most 10,000 USDC'],
    ['99999999999999999999999999', 'at most 10,000 USDC'],
  ])('rejects %o with a 400', (input, message) => {
    let thrown: unknown;
    try {
      parseUsdcAmount(input);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(ApiError);
    expect((thrown as ApiError).status).toBe(400);
    expect((thrown as ApiError).message).toContain(message);
  });

  it('caps at 10,000 USDC', () => {
    expect(MAX_ACTION_USDC_AMOUNT).toBe(10_000);
  });
});

describe('formatUsdcAmount', () => {
  it.each([
    [25_000_000n, '25'],
    [12_500_000n, '12.5'],
    [1n, '0.000001'],
    [10_000_000_000n, '10000'],
  ])('formats %s as %s', (raw, text) => {
    expect(formatUsdcAmount(raw)).toBe(text);
  });
});
