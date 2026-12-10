import { describe, expect, it } from 'vitest';
import { MAX_IMPACT_PCT } from './constants.js';
import { estimateBuyImpactPct, floorFriendlyUsd, maxSizeForImpactUsd } from './sizing.js';

describe('estimateBuyImpactPct', () => {
  it('is x / (R/2 + x) in percent', () => {
    // $20 against $1M: 20 / 500,020.
    expect(estimateBuyImpactPct(20, 1_000_000)).toBeCloseTo((20 / 500_020) * 100, 12);
    // An order as large as the USDC side loses half the output.
    expect(estimateBuyImpactPct(500_000, 1_000_000)).toBeCloseTo(50, 12);
  });

  it('is 0 for an empty order and grows with the order size', () => {
    expect(estimateBuyImpactPct(0, 1_000_000)).toBe(0);
    let previous = -1;
    for (const size of [1, 10, 100, 1_000, 10_000, 100_000, 1_000_000]) {
      const impact = estimateBuyImpactPct(size, 1_000_000)!;
      expect(impact).toBeGreaterThan(previous);
      expect(impact).toBeLessThan(100);
      previous = impact;
    }
  });

  it('shrinks as the reserve grows', () => {
    const shallow = estimateBuyImpactPct(20, 25_000)!;
    const deep = estimateBuyImpactPct(20, 25_000_000)!;
    expect(deep).toBeLessThan(shallow);
    expect(deep).toBeGreaterThan(0);
  });

  it('is null without a usable reserve or size', () => {
    for (const reserve of [null, undefined, 0, -5, Number.NaN, Infinity]) {
      expect(estimateBuyImpactPct(20, reserve)).toBeNull();
    }
    expect(estimateBuyImpactPct(-1, 1_000_000)).toBeNull();
    expect(estimateBuyImpactPct(Number.NaN, 1_000_000)).toBeNull();
  });
});

describe('maxSizeForImpactUsd', () => {
  it('inverts the impact formula and rounds down to two significant digits', () => {
    // 0.005 * 500,000 / 0.995 = 2,512.56… → 2,500
    expect(maxSizeForImpactUsd(1_000_000)).toBe(2_500);
    // $5M: 12,562.8… → 12,000
    expect(maxSizeForImpactUsd(5_000_000)).toBe(12_000);
    // The minimum display reserve, $25,000: 62.81… → 62
    expect(maxSizeForImpactUsd(25_000)).toBe(62);
  });

  it('keeps the impact of the suggested size at or under the cap', () => {
    for (const reserve of [25_000, 99_999, 1_234_567, 87_654_321, 3e9]) {
      const size = maxSizeForImpactUsd(reserve)!;
      expect(estimateBuyImpactPct(size, reserve)!).toBeLessThanOrEqual(MAX_IMPACT_PCT);
    }
  });

  it('grows with the reserve', () => {
    let previous = -1;
    for (const reserve of [25_000, 100_000, 1e6, 1e7, 1e8, 1e9]) {
      const size = maxSizeForImpactUsd(reserve)!;
      expect(size).toBeGreaterThan(previous);
      previous = size;
    }
  });

  it('is 0 for a tiny reserve and null without one', () => {
    expect(maxSizeForImpactUsd(100)).toBe(0);
    expect(maxSizeForImpactUsd(0)).toBeNull();
    expect(maxSizeForImpactUsd(null)).toBeNull();
    expect(maxSizeForImpactUsd(Number.NaN)).toBeNull();
    expect(maxSizeForImpactUsd(1_000_000, 0)).toBeNull();
    expect(maxSizeForImpactUsd(1_000_000, 100)).toBeNull();
  });

  it('stays finite for a huge reserve', () => {
    expect(maxSizeForImpactUsd(1e15)).toBe(2.5e12);
  });
});

describe('floorFriendlyUsd', () => {
  it('rounds down, never up', () => {
    expect(floorFriendlyUsd(3_247.9)).toBe(3_200);
    expect(floorFriendlyUsd(3_200)).toBe(3_200);
    // Float noise of an exact step stays on the step.
    expect(floorFriendlyUsd(3_199.9999999999995)).toBe(3_200);
    expect(floorFriendlyUsd(3_199.9)).toBe(3_100);
    expect(floorFriendlyUsd(99.9)).toBe(99);
    expect(floorFriendlyUsd(100)).toBe(100);
    expect(floorFriendlyUsd(1_259_000)).toBe(1_200_000);
    expect(floorFriendlyUsd(0.5)).toBe(0);
    expect(floorFriendlyUsd(Number.NaN)).toBe(0);
  });
});
