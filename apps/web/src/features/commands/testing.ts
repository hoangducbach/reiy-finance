import type { Command } from '@reiy/core';

/** Test fixture: a `buy_below_reference` command, overridable field by field. */
export function makeCommand(overrides: Partial<Command> = {}): Command {
  const assetId = overrides.assetId ?? 'sp500-tokenized-etf';
  const token = overrides.token ?? {
    mint: 'GCkWCknJ46pyPNHC9DPjTxedvjLHYJUVioxe7X5o6xa4',
    symbol: 'SPYX',
    issuerId: 'xstocks',
  };
  const type = overrides.type ?? 'buy_below_reference';
  return {
    id: `${type}:${assetId}:${token.mint}`,
    type,
    assetId,
    assetName: 'S&P 500 ETF',
    assetImage: 'https://coin-images.coingecko.com/coins/images/66695/small/spy.png',
    token,
    title: 'Buy S&P 500 ETF 1.0% below the NYSE close of Dec 8, through SPYX',
    action: { kind: 'buy', suggestedAmountUsd: '20' },
    metrics: {
      priceUsd: 594,
      referenceCloseUsd: 600,
      referenceDate: '2026-12-08',
      premiumPct: -1,
      reserveUsd: 5_000_000,
      session: 'CLOSED',
    },
    severity: 'opportunity',
    updatedAt: '2026-12-09T10:00:00.000Z',
    ...overrides,
  };
}
