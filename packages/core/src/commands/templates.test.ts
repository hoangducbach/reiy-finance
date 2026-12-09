import { describe, expect, it } from 'vitest';
import {
  blockedAlertTitle,
  buyBelowReferenceTitle,
  explainChoice,
  formatPct,
  formatTradingDate,
  formatUsd,
  multiplierAlertTitle,
  offHoursGapTitle,
  pausedAlertTitle,
  takeProfitTitle,
} from './templates.js';

describe('formatters', () => {
  it.each([
    [0.8, '0.8%'],
    [-0.8000000000000007, '0.8%'],
    [0.79, '0.8%'],
    [1.25, '1.3%'],
    [-0.04, '0.0%'],
    [12, '12.0%'],
  ])('formats %d as %s', (value, text) => {
    expect(formatPct(value)).toBe(text);
  });

  it.each([
    ['20', '$20'],
    [20, '$20'],
    ['20.5', '$20.50'],
    [1234.567, '$1234.57'],
  ])('formats %j as %s', (amount, text) => {
    expect(formatUsd(amount)).toBe(text);
  });

  it('rejects a non-numeric amount', () => {
    expect(() => formatUsd('abc')).toThrow(RangeError);
  });
});

describe('titles', () => {
  it('builds the buy title', () => {
    expect(
      buyBelowReferenceTitle({
        assetName: 'NVIDIA',
        discountPct: 0.8,
        referenceDate: '2026-12-08',
        tokenSymbol: 'NVDAx',
      }),
    ).toBe('Buy NVIDIA 0.8% below the NYSE close of Dec 8, through NVDAx');
  });

  it('builds the off-hours titles in both directions', () => {
    expect(offHoursGapTitle({ assetName: 'NVIDIA', premiumPct: 1.5 })).toBe(
      'NVIDIA trades 1.5% above its last NYSE close while the market is closed',
    );
    expect(offHoursGapTitle({ assetName: 'NVIDIA', premiumPct: -2.04 })).toBe(
      'NVIDIA trades 2.0% below its last NYSE close while the market is closed',
    );
  });

  it('builds the safety titles', () => {
    expect(pausedAlertTitle('NVDAx')).toBe('NVDAx is paused by its issuer — trading is blocked');
    const effectiveSec = Date.UTC(2026, 11, 9, 14, 30) / 1000;
    expect(multiplierAlertTitle('NVDAx', effectiveSec)).toBe(
      'NVDAx is changing its share multiplier — trading resumes at 14:45 UTC',
    );
    expect(multiplierAlertTitle('NVDAx')).toBe(
      'NVDAx is changing its share multiplier — trading resumes shortly',
    );
    expect(multiplierAlertTitle('NVDAx', null)).toBe(
      'NVDAx is changing its share multiplier — trading resumes shortly',
    );
    expect(blockedAlertTitle('NVDAx')).toBe('NVDAx failed the safety check — trading is blocked');
  });

  it('builds the take-profit title', () => {
    expect(takeProfitTitle({ assetName: 'NVIDIA', pnlPct: 5.04 })).toBe(
      'You are up 5.0% on NVIDIA — sell half?',
    );
  });
});

describe('explainChoice', () => {
  const base = { assetName: 'NVIDIA', amountUsd: '20', chosenSymbol: 'NVDAx' };

  it('names the advantage over the runner-up', () => {
    expect(
      explainChoice({ ...base, runnerUp: { symbol: 'NVDAon', chosenAdvantagePct: 0.4 } }),
    ).toBe('NVDAx gives 0.4% more NVIDIA shares than NVDAon for $20 after fees.');
  });

  it('says the shares are equal when the advantage rounds to 0.0%', () => {
    expect(
      explainChoice({ ...base, runnerUp: { symbol: 'NVDAon', chosenAdvantagePct: 0.04 } }),
    ).toBe('NVDAx gives as many NVIDIA shares as NVDAon for $20 after fees.');
  });

  it('handles a single quoted token', () => {
    expect(explainChoice({ ...base, amountUsd: '20.5', runnerUp: null })).toBe(
      'NVDAx is the only NVIDIA token quoted for $20.50 after fees.',
    );
  });
});

describe('formatTradingDate', () => {
  it.each([
    ['2026-12-08', 'Dec 8'],
    ['2027-01-15', 'Jan 15'],
    ['2026-07-04', 'Jul 4'],
  ])('formats %s as %s', (input, expected) => {
    expect(formatTradingDate(input)).toBe(expected);
  });

  it.each(['', '2026-13-01', '08/12/2026', 'Dec 8'])('returns %j unchanged', (input) => {
    expect(formatTradingDate(input)).toBe(input);
  });
});
