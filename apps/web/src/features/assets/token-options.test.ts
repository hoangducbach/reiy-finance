import { describe, expect, it } from 'vitest';
import type { AssetSolanaToken } from './api';
import { buildTokenOptions } from './token-options';

const X = 'GCkWCknJ46pyPNHC9DPjTxedvjLHYJUVioxe7X5o6xa4';
const O = 'GGfoM4FJeQ8CXTXhaWiekqRQAtYVDNAKHDdJAu8PrHtm';
const B = 'Bm1111111111111111111111111111111111111111';

const tokens: AssetSolanaToken[] = [
  { symbol: 'SPYX', issuer_details: { name: 'xStocks' }, solanaMint: X },
  { symbol: 'SPYON', issuer_details: { name: 'Ondo Global Markets' }, solanaMint: O },
];

describe('buildTokenOptions', () => {
  it('joins tokens with quotes and computes the premium vs the close', () => {
    const [x, o] = buildTokenOptions(
      tokens,
      {
        [X]: { priceUsd: 594, reserveUsd: 5_000_000 },
        [O]: { priceUsd: 606, reserveUsd: 3_000_000 },
      },
      600,
    );
    expect(x).toMatchObject({ mint: X, symbol: 'SPYX', issuerName: 'xStocks', priceUsd: 594 });
    expect(x?.premiumPct).toBeCloseTo(-1, 9);
    expect(o?.premiumPct).toBeCloseTo(1, 9);
  });

  it('shows symbols like the feed: NVDAx, NVDAon, NBIS', () => {
    const lowercase: AssetSolanaToken[] = [
      { symbol: 'spyx', issuer_details: { id: 'xstocks-ecosystem' }, solanaMint: X },
      { symbol: 'spyon', issuer_details: { id: 'ondo-tokenized-assets' }, solanaMint: O },
      { symbol: 'nbis', issuer_details: { id: 'backpack' }, solanaMint: B },
    ];
    expect(buildTokenOptions(lowercase, {}, null).map((o) => o.symbol)).toEqual([
      'SPYx',
      'SPYon',
      'NBIS',
    ]);
  });

  it('marks the cheapest and the deepest token', () => {
    const options = buildTokenOptions(
      tokens,
      {
        [X]: { priceUsd: 596, reserveUsd: 1_000_000 },
        [O]: { priceUsd: 594, reserveUsd: 3_000_000 },
      },
      600,
    );
    expect(options.map((o) => [o.symbol, o.cheapest, o.deepest])).toEqual([
      ['SPYX', false, false],
      ['SPYON', true, true],
    ]);
  });

  it('gives no badge to a lone token or when only one token has a value', () => {
    const lone = buildTokenOptions(tokens.slice(0, 1), { [X]: { priceUsd: 1, reserveUsd: 1 } }, 1);
    expect(lone[0]).toMatchObject({ cheapest: false, deepest: false });

    const half = buildTokenOptions(
      tokens,
      { [X]: { priceUsd: 594, reserveUsd: null }, [O]: { priceUsd: null, reserveUsd: 10 } },
      600,
    );
    expect(half.every((o) => !o.cheapest && !o.deepest)).toBe(true);
  });

  it('keeps the first token on a tie', () => {
    const options = buildTokenOptions(
      tokens,
      { [X]: { priceUsd: 594, reserveUsd: 1 }, [O]: { priceUsd: 594, reserveUsd: 1 } },
      600,
    );
    expect(options.map((o) => [o.cheapest, o.deepest])).toEqual([
      [true, true],
      [false, false],
    ]);
  });

  it('handles missing quotes, a missing close and missing names', () => {
    const options = buildTokenOptions(
      [...tokens, { solanaMint: B }, { name: 'Named only', solanaMint: B }],
      {},
      null,
    );
    expect(options.map((o) => [o.symbol, o.issuerName, o.priceUsd, o.premiumPct])).toEqual([
      ['SPYX', 'xStocks', null, null],
      ['SPYON', 'Ondo Global Markets', null, null],
      ['Bm11', null, null, null],
      ['Named only', null, null, null],
    ]);
  });
});
