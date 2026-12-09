import { describe, expect, it } from 'vitest';
import {
  formatCloseDate,
  formatCompactUsd,
  formatMultiplier,
  formatPremiumRelative,
  formatUsdAmount,
  sessionLabel,
} from './format';

describe('formatCompactUsd', () => {
  it('abbreviates large sums with one decimal', () => {
    expect(formatCompactUsd(5_000_000)).toBe('$5.0M');
    expect(formatCompactUsd(25_400)).toBe('$25.4K');
    expect(formatCompactUsd(950)).toBe('$950.0');
  });

  it('shows a placeholder for missing or invalid values', () => {
    expect(formatCompactUsd(null)).toBe('—');
    expect(formatCompactUsd(undefined)).toBe('—');
    expect(formatCompactUsd(Number.NaN)).toBe('—');
    expect(formatCompactUsd(-1)).toBe('—');
  });
});

describe('formatCloseDate', () => {
  it('formats the NYSE close date without shifting the day', () => {
    expect(formatCloseDate('2026-12-08')).toBe('Dec 8');
    expect(formatCloseDate('2026-01-01')).toBe('Jan 1');
  });

  it('returns null for anything that is not YYYY-MM-DD', () => {
    expect(formatCloseDate(null)).toBeNull();
    expect(formatCloseDate('')).toBeNull();
    expect(formatCloseDate('2026-12-08T00:00:00Z')).toBeNull();
  });
});

describe('formatMultiplier', () => {
  it('keeps up to 6 significant digits', () => {
    expect(formatMultiplier(1)).toBe('1');
    expect(formatMultiplier(1.0512345678)).toBe('1.05123');
    expect(formatMultiplier(0.5)).toBe('0.5');
  });

  it('shows a placeholder for non-finite values', () => {
    expect(formatMultiplier(Number.POSITIVE_INFINITY)).toBe('—');
  });
});

describe('sessionLabel', () => {
  it('names every NYSE session in plain words', () => {
    expect(sessionLabel('REGULAR')).toBe('NYSE open');
    expect(sessionLabel('PRE_MARKET')).toBe('Pre-market');
    expect(sessionLabel('AFTER_HOURS')).toBe('After hours');
    expect(sessionLabel('CLOSED')).toBe('NYSE closed');
  });
});

describe('formatUsdAmount', () => {
  it('formats decimal strings without float math', () => {
    expect(formatUsdAmount('20')).toBe('$20');
    expect(formatUsdAmount('12.50')).toBe('$12.5');
    expect(formatUsdAmount('1000')).toBe('$1,000');
  });

  it('returns null for missing or invalid amounts', () => {
    expect(formatUsdAmount(undefined)).toBeNull();
    expect(formatUsdAmount('')).toBeNull();
    expect(formatUsdAmount('abc')).toBeNull();
  });
});

describe('formatPremiumRelative', () => {
  it('reads a premium as words with one decimal', () => {
    expect(formatPremiumRelative(-1)).toBe('1.0% below');
    expect(formatPremiumRelative(-1.04)).toBe('1.0% below');
    expect(formatPremiumRelative(0.45)).toBe('0.5% above');
  });

  it('says "at" for a premium that rounds to zero', () => {
    expect(formatPremiumRelative(0.04)).toBe('at');
    expect(formatPremiumRelative(-0.04)).toBe('at');
  });

  it('returns null without a value', () => {
    expect(formatPremiumRelative(null)).toBeNull();
    expect(formatPremiumRelative(Number.NaN)).toBeNull();
  });
});
