import { describe, expect, it } from 'vitest';
import { MIN_CONFIDENCE_SESSIONS } from './constants.js';
import {
  alignDailyPremiums,
  confidenceLevel,
  discountConfidence,
  mean,
  sampleStdDev,
} from './confidence.js';

/** Ten sessions alternating at ±0.2%: mean 0, sample std 0.2108… */
const CALM = [0.2, -0.2, 0.2, -0.2, 0.2, -0.2, 0.2, -0.2, 0.2, -0.2];

describe('mean and sampleStdDev', () => {
  it('match the textbook values', () => {
    expect(mean([2, 4, 4, 4, 5, 5, 7, 9])).toBe(5);
    // Sample (n − 1) std of the classic example: sqrt(32 / 7).
    expect(sampleStdDev([2, 4, 4, 4, 5, 5, 7, 9])).toBeCloseTo(Math.sqrt(32 / 7), 12);
  });

  it('are NaN without enough values', () => {
    expect(mean([])).toBeNaN();
    expect(sampleStdDev([1])).toBeNaN();
  });
});

describe('confidenceLevel', () => {
  it('uses 2σ for rare and 1σ for uncommon', () => {
    expect(confidenceLevel(2)).toBe('rare');
    expect(confidenceLevel(1.99)).toBe('uncommon');
    expect(confidenceLevel(1)).toBe('uncommon');
    expect(confidenceLevel(0.99)).toBe('common');
    expect(confidenceLevel(-3)).toBe('common');
  });
});

describe('discountConfidence', () => {
  it('rates a discount far below a calm history as rare', () => {
    const confidence = discountConfidence(-1, CALM)!;
    const std = sampleStdDev(CALM);
    expect(confidence.level).toBe('rare');
    expect(confidence.sigma).toBeCloseTo(1 / std, 2);
    expect(confidence.percentile).toBe(100);
    expect(confidence.sessions).toBe(10);
    expect(confidence.meanPremiumPct).toBe(0);
    expect(confidence.stdPremiumPct).toBeCloseTo(std, 3);
  });

  it('rates a discount the token usually has as common, with a negative sigma when shallower', () => {
    const usual = [-1.2, -1, -0.8, -1.1, -0.9, -1, -1.2, -0.8, -1, -1];
    const confidence = discountConfidence(-0.9, usual)!;
    expect(confidence.level).toBe('common');
    expect(confidence.sigma).toBeLessThan(0);
    // Deeper than the sessions at -0.8 only.
    expect(confidence.percentile).toBe(20);
  });

  it('rates a one-sigma discount as uncommon', () => {
    const std = sampleStdDev(CALM);
    expect(discountConfidence(-1.5 * std, CALM)?.level).toBe('uncommon');
  });

  it('is null below the minimum session count', () => {
    expect(discountConfidence(-1, CALM.slice(0, MIN_CONFIDENCE_SESSIONS - 1))).toBeNull();
    expect(discountConfidence(-1, [])).toBeNull();
    expect(discountConfidence(-1, null)).toBeNull();
    expect(discountConfidence(-1, undefined)).toBeNull();
  });

  it('is null for a flat history or a missing premium', () => {
    expect(discountConfidence(-1, new Array<number>(12).fill(-0.5))).toBeNull();
    expect(discountConfidence(null, CALM)).toBeNull();
    expect(discountConfidence(Number.NaN, CALM)).toBeNull();
  });

  it('ignores non-finite samples', () => {
    expect(discountConfidence(-1, [...CALM, Number.NaN])?.sessions).toBe(10);
  });
});

describe('alignDailyPremiums', () => {
  const nyse = [
    { date: '2026-12-01', closeUsd: 100 },
    { date: '2026-12-02', closeUsd: 200 },
    { date: '2026-12-03', closeUsd: 100 },
    { date: '2026-12-04', closeUsd: 100 },
  ];

  it('pairs closes of the same date, oldest first, before the cut-off date', () => {
    const token = [
      { date: '2026-12-04', closeUsd: 99 },
      { date: '2026-12-02', closeUsd: 202 },
      // A weekend candle has no NYSE close.
      { date: '2026-12-05', closeUsd: 98 },
      { date: '2026-12-01', closeUsd: 100.5 },
    ];
    const premiums = alignDailyPremiums(token, nyse, '2026-12-04');
    expect(premiums).toHaveLength(2);
    expect(premiums[0]).toBeCloseTo(0.5, 9);
    expect(premiums[1]).toBeCloseTo(1, 9);
  });

  it('drops split-sized jumps and non-positive prices', () => {
    const token = [
      { date: '2026-12-01', closeUsd: 50 },
      { date: '2026-12-02', closeUsd: 0 },
      { date: '2026-12-03', closeUsd: 99.5 },
    ];
    const premiums = alignDailyPremiums(token, nyse, '2026-12-31');
    expect(premiums).toHaveLength(1);
    expect(premiums[0]).toBeCloseTo(-0.5, 9);
  });
});
