import { SOLANA_USDC_MINT } from '@reiy/core';
import { describe, expect, it } from 'vitest';
import { summarizeWallet } from './wallet-summary';

describe('summarizeWallet', () => {
  it('totals the wallet, keeps tokens with a balance (not USDC) largest first, and joins PnL', () => {
    const summary = summarizeWallet(
      {
        attributes: {
          total_value_usd: '2767.8',
          balances: [
            { address: 'small', symbol: 'AAA', balance: '1', value_usd: '10' },
            { address: SOLANA_USDC_MINT, symbol: 'USDC', balance: '500', value_usd: '500.05' },
            { address: 'big', symbol: 'NVDAX', balance: '12.5', value_usd: '2257.75' },
            { address: 'new', symbol: 'NEW', balance: null, value_usd: null },
            { address: 'zero', symbol: 'ZERO', balance: '0', value_usd: '0' },
          ],
        },
      },
      {
        attributes: {
          total_realized_pnl_usd: '12.34',
          total_unrealized_pnl_usd: '56.78',
          token_stats: [{ address: 'big', unrealized_pnl_usd: '56.78' }],
        },
      },
    );
    expect(summary.totalUsd).toBe(2767.8);
    expect(summary.realizedPnlUsd).toBe(12.34);
    expect(summary.unrealizedPnlUsd).toBe(56.78);
    expect(summary.cashUsd).toBe(500.05);
    expect(summary.holdings.map((h) => h.symbol)).toEqual(['NVDAX', 'AAA']);
    expect(summary.holdings[0]).toMatchObject({ balance: '12.5', unrealizedPnlUsd: 56.78 });
  });

  it('reads missing data as unknown', () => {
    expect(summarizeWallet(undefined, undefined)).toEqual({
      totalUsd: null,
      unrealizedPnlUsd: null,
      realizedPnlUsd: null,
      holdings: [],
      cashUsd: null,
    });
  });
});

describe('summarizeWallet with numeric USD values', () => {
  // Regression: the upstream may send numbers where the types say decimal strings; `usd()` used to
  // call `.trim()` on them and the whole deck fell into its error boundary after sign-in.
  it('accepts numbers as well as strings and never throws', () => {
    const balances = {
      attributes: {
        total_value_usd: 2767.8,
        balances: [{ address: 'big', symbol: 'NVDAX', balance: 12.5, value_usd: 2257.75 }],
      },
    } as unknown as Parameters<typeof summarizeWallet>[0];
    const pnl = {
      attributes: { total_unrealized_pnl_usd: 12, total_realized_pnl_usd: 0, token_stats: [] },
    } as unknown as Parameters<typeof summarizeWallet>[1];

    const summary = summarizeWallet(balances, pnl);

    expect(summary.totalUsd).toBe(2767.8);
    expect(summary.unrealizedPnlUsd).toBe(12);
    expect(summary.holdings.map((h) => [h.symbol, h.valueUsd, h.balance])).toEqual([
      ['NVDAX', 2257.75, '12.5'],
    ]);
  });
});
