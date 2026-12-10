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
