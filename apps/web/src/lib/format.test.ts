import { describe, expect, it } from 'vitest';
import { formatPct, formatTokenAmount, formatUsd, relativeTime, shortAddress } from './format';

const MINUS = '−';

describe('formatUsd', () => {
  it('always shows two decimals with grouping', () => {
    expect(formatUsd(1234.5)).toBe('$1,234.50');
    expect(formatUsd(0)).toBe('$0.00');
    expect(formatUsd(182.456)).toBe('$182.46');
  });

  it('uses a real minus sign, and none when the value rounds to zero', () => {
    expect(formatUsd(-3)).toBe(`${MINUS}$3.00`);
    expect(formatUsd(-0.001)).toBe('$0.00');
  });

  it('shows a dash for missing values', () => {
    expect(formatUsd(null)).toBe('—');
    expect(formatUsd(undefined)).toBe('—');
    expect(formatUsd(Number.NaN)).toBe('—');
  });
});

describe('formatPct', () => {
  it('signs and rounds to one decimal', () => {
    expect(formatPct(1.09)).toBe('+1.1%');
    expect(formatPct(-2)).toBe(`${MINUS}2.0%`);
    expect(formatPct(12.345)).toBe('+12.3%');
  });

  it('drops the sign when the value rounds to zero', () => {
    expect(formatPct(0)).toBe('0.0%');
    expect(formatPct(-0.04)).toBe('0.0%');
    expect(formatPct(0.04)).toBe('0.0%');
  });

  it('shows a dash for missing values', () => {
    expect(formatPct(null)).toBe('—');
  });
});

describe('formatTokenAmount', () => {
  it('groups the integer part and trims the fraction', () => {
    expect(formatTokenAmount('1234.5678901')).toBe('1,234.56789');
    expect(formatTokenAmount('1234567')).toBe('1,234,567');
    expect(formatTokenAmount('0.5000')).toBe('0.5');
    expect(formatTokenAmount('007.10')).toBe('7.1');
  });

  it('rounds toward zero instead of up', () => {
    expect(formatTokenAmount('0.9999999')).toBe('0.999999');
    expect(formatTokenAmount('1.99', { maxDecimals: 1 })).toBe('1.9');
    expect(formatTokenAmount('1.99', { maxDecimals: 0 })).toBe('1');
  });

  it('keeps precision beyond what a float holds', () => {
    expect(formatTokenAmount('123456789012345678901.123456789', { maxDecimals: 9 })).toBe(
      '123,456,789,012,345,678,901.123456789',
    );
  });

  it('handles negatives and zero', () => {
    expect(formatTokenAmount('-1500.25')).toBe(`${MINUS}1,500.25`);
    expect(formatTokenAmount('-0.0000001')).toBe('0');
    expect(formatTokenAmount('0')).toBe('0');
  });

  it('rejects strings that are not decimals', () => {
    expect(() => formatTokenAmount('1e6')).toThrow(RangeError);
    expect(() => formatTokenAmount('abc')).toThrow(RangeError);
    expect(() => formatTokenAmount('')).toThrow(RangeError);
  });
});

describe('shortAddress', () => {
  it('truncates in the middle', () => {
    expect(shortAddress('Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh')).toBe('Xsc9…qEh');
    expect(shortAddress('Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh', { head: 6, tail: 6 })).toBe(
      'Xsc9qv…mx9qEh',
    );
  });

  it('leaves short strings alone', () => {
    expect(shortAddress('abcdefgh')).toBe('abcdefgh');
  });
});

describe('relativeTime', () => {
  const now = new Date('2026-01-01T12:00:00Z').getTime();

  it('picks a compact unit', () => {
    expect(relativeTime(now - 2_000, now)).toBe('2 s ago');
    expect(relativeTime(now - 59_999, now)).toBe('59 s ago');
    expect(relativeTime(now - 5 * 60_000, now)).toBe('5 min ago');
    expect(relativeTime(now - 3 * 3_600_000, now)).toBe('3 h ago');
    expect(relativeTime(new Date(now - 2 * 86_400_000), new Date(now))).toBe('2 d ago');
  });

  it('reads the present and the future as just now', () => {
    expect(relativeTime(now, now)).toBe('just now');
    expect(relativeTime(now + 5_000, now)).toBe('just now');
  });
});
