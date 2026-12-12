import { describe, expect, it } from 'vitest';
import type { WatchlistAsset, WatchlistToken } from './api';
import { buildHoldingRows } from './holdings';
import type { Holding } from './wallet-summary';

const X = 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh';
const O = 'gEGtLTPNQ7jcg25zTetkbmF7teoDLcrfTnQfmn2ondo';

function token(mint: string, symbol: string, over: Partial<WatchlistToken> = {}): WatchlistToken {
  return {
    mint,
    symbol,
    issuerId: symbol.endsWith('x') ? 'xstocks' : 'ondo-tokenized-assets',
    priceUsd: 128,
    reserveUsd: 1_000_000,
    premiumPct: -1.2,
    safety: {
      tradable: true,
      blockedReason: null,
      isPaused: false,
      inMultiplierTransitionWindow: false,
      isToken2022: true,
      permanentDelegate: null,
      transferHookProgramId: null,
    },
    ...over,
  };
}

const nvidia: WatchlistAsset = {
  assetId: 'nvidia',
  assetName: 'NVIDIA',
  ticker: 'NVDA',
  assetImage: 'https://img/nvda.png',
  reference: { closeUsd: 130, date: '2026-12-11' },
  displayMint: X,
  tokens: [token(X, 'NVDAx'), token(O, 'NVDAon', { safety: null, priceUsd: null })],
};

const holding = (over: Partial<Holding>): Holding => ({
  mint: X,
  symbol: 'NVDAX',
  name: 'NVIDIA xStock',
  balance: '0.5',
  valueUsd: 64,
  unrealizedPnlUsd: 4,
  ...over,
});

describe('buildHoldingRows', () => {
  it('joins a position with its stock, live price, gap and safety', () => {
    expect(buildHoldingRows([holding({})], [nvidia])[0]).toEqual({
      mint: X,
      symbol: 'NVDAx',
      name: 'NVIDIA',
      assetId: 'nvidia',
      image: 'https://img/nvda.png',
      issuerId: 'xstocks',
      balance: '0.5',
      valueUsd: 64,
      priceUsd: 128,
      unrealizedPnlUsd: 4,
      unrealizedPnlPct: (4 / 60) * 100,
      premiumPct: -1.2,
      safety: 'clear',
      tradable: true,
    });
  });

  it('matches any token of the stock and falls back to value ÷ balance for the price', () => {
    const [row] = buildHoldingRows(
      [holding({ mint: O, symbol: 'NVDAON', valueUsd: 30, balance: '0.25' })],
      [nvidia],
    );
    expect(row).toMatchObject({ assetId: 'nvidia', symbol: 'NVDAon', priceUsd: 120 });
    expect(row?.safety).toBe('unknown');
    expect(row?.tradable).toBe(true);
  });

  it('offers no trading for unlisted, blocked or demo tokens', () => {
    const blocked: WatchlistAsset = {
      ...nvidia,
      tokens: [token(X, 'NVDAx', { safety: { ...token(X, 'NVDAx').safety!, tradable: false } })],
    };
    expect(buildHoldingRows([holding({})], [blocked])[0]?.tradable).toBe(false);
    const unlisted = buildHoldingRows([holding({ mint: 'Other1111', name: 'Bonk' })], [nvidia])[0];
    expect(unlisted).toMatchObject({ assetId: null, name: 'Bonk', tradable: false });
    const demo: WatchlistAsset = { ...nvidia, assetId: 'reiy-demo' };
    expect(buildHoldingRows([holding({})], [demo])[0]?.tradable).toBe(false);
  });

  it('cannot tell a PnL percent without a positive cost', () => {
    expect(
      buildHoldingRows([holding({ unrealizedPnlUsd: null })], [nvidia])[0]?.unrealizedPnlPct,
    ).toBeNull();
    expect(
      buildHoldingRows([holding({ valueUsd: 4, unrealizedPnlUsd: 4 })], [nvidia])[0]
        ?.unrealizedPnlPct,
    ).toBeNull();
  });
});
