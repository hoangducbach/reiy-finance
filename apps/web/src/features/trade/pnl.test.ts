import { describe, expect, it } from 'vitest';
import { costBasisOf, estimateSellPnl } from './pnl';

describe('estimateSellPnl', () => {
  it('compares the USDC received with the sold share of the cost', () => {
    // Holding 0.08 shares that cost $10; selling half for $5.50.
    const pnl = estimateSellPnl({
      proceedsUsd: 5.5,
      soldShares: '0.04',
      balance: '0.08',
      costBasisUsd: 10,
    });
    expect(pnl?.usd).toBeCloseTo(0.5);
    expect(pnl?.pct).toBeCloseTo(10);
  });

  it('reports a loss with a negative sign', () => {
    const pnl = estimateSellPnl({
      proceedsUsd: 9,
      soldShares: '1',
      balance: '1',
      costBasisUsd: 10,
    });
    expect(pnl?.usd).toBeCloseTo(-1);
    expect(pnl?.pct).toBeCloseTo(-10);
  });

  it('is null without a balance or a positive cost', () => {
    expect(
      estimateSellPnl({ proceedsUsd: 5, soldShares: '1', balance: null, costBasisUsd: 10 }),
    ).toBeNull();
    expect(
      estimateSellPnl({ proceedsUsd: 5, soldShares: '1', balance: '1', costBasisUsd: null }),
    ).toBeNull();
    expect(
      estimateSellPnl({ proceedsUsd: 5, soldShares: '0', balance: '1', costBasisUsd: 10 }),
    ).toBeNull();
  });
});

describe('costBasisOf', () => {
  it('is value minus unrealized PnL when positive', () => {
    expect(costBasisOf(9.92, -0.04)).toBeCloseTo(9.96);
    expect(costBasisOf(null, 1)).toBeNull();
    expect(costBasisOf(1, 1)).toBeNull();
  });
});
