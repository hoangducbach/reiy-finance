import { describe, expect, it } from 'vitest';
import { makeCommand } from '@/features/commands/testing';
import type { ScreenerRow, WatchlistAsset, WatchlistToken } from './api';
import { buildMarketRows, filterMarketRows, MAX_MARKET_ROWS, rowToken } from './markets';

const row = (id: string, asset_type: string, price = 100): ScreenerRow => ({
  id,
  asset_type,
  name: id,
  symbol: id.slice(0, 4),
  image: null,
  tokenized_market_data: { current_price: price },
});

const SAFE = {
  tradable: true,
  blockedReason: null,
  isPaused: false,
  inMultiplierTransitionWindow: false,
  isToken2022: true,
  permanentDelegate: null,
  transferHookProgramId: null,
};
const PAUSED = { ...SAFE, tradable: false, blockedReason: 'MINT_PAUSED_BY_ISSUER', isPaused: true };

const token = (mint: string, overrides: Partial<WatchlistToken> = {}): WatchlistToken => ({
  mint,
  symbol: `${mint}x`,
  issuerId: 'xstocks-ecosystem',
  priceUsd: 100,
  reserveUsd: 1_000_000,
  premiumPct: 0,
  safety: SAFE,
  ...overrides,
});

const asset = (
  assetId: string,
  tokens: WatchlistToken[],
  displayMint: string | null = tokens[0]?.mint ?? null,
): WatchlistAsset => ({
  assetId,
  assetName: assetId.toUpperCase(),
  ticker: assetId.slice(0, 4),
  assetImage: null,
  reference: { closeUsd: 100, date: '2026-12-08' },
  displayMint,
  tokens,
});

const WATCHLIST: WatchlistAsset[] = [
  asset('nvda', [token('NV1', { priceUsd: 180, premiumPct: -0.6, reserveUsd: 2_000_000 })]),
  asset('aapl', [token('AA1', { premiumPct: 1.2 })]),
  asset('paus', [token('PA1', { safety: PAUSED, premiumPct: null })], null),
  asset('tsla', [token('TS1', { safety: null, premiumPct: null, reserveUsd: null })], null),
];

const buy = makeCommand({ assetId: 'spy' });
const alert = makeCommand({
  id: 'alert',
  assetId: 'paus',
  type: 'safety_alert',
  action: { kind: 'view' },
  severity: 'warning',
  metrics: { ...makeCommand().metrics, priceUsd: 12.5, premiumPct: null },
});
const gapUp = makeCommand({
  id: 'gap',
  assetId: 'tsla',
  type: 'off_hours_gap',
  action: { kind: 'view' },
  metrics: { ...makeCommand().metrics, premiumPct: 2.5 },
});

describe('buildMarketRows from the watchlist', () => {
  it('gives every watched asset its token, price, gap, liquidity and safety', () => {
    const rows = buildMarketRows({ watchlist: WATCHLIST }, []);
    expect(rows.map((r) => r.assetId)).toEqual(['nvda', 'aapl', 'paus', 'tsla']);
    expect(rows[0]).toEqual({
      assetId: 'nvda',
      name: 'NVDA',
      symbol: 'NVDA',
      image: null,
      token: { mint: 'NV1', symbol: 'NV1x', issuerId: 'xstocks-ecosystem' },
      priceUsd: 180,
      premiumPct: -0.6,
      reserveUsd: 2_000_000,
      safety: 'clear',
    });
    expect(rows[2]).toMatchObject({ token: { mint: 'PA1' }, safety: 'blocked' });
    expect(rows[3]).toMatchObject({ token: { mint: 'TS1' }, premiumPct: null, safety: 'unknown' });
  });

  it('lets the live feed override its asset and adds feed-only assets', () => {
    const rows = buildMarketRows({ watchlist: WATCHLIST }, [buy, alert, gapUp]);
    expect(rows.map((r) => r.assetId)).toEqual(['nvda', 'aapl', 'paus', 'tsla', 'spy']);
    expect(rows[2]).toMatchObject({ priceUsd: 12.5, safety: 'blocked', token: alert.token });
    expect(rows[3]).toMatchObject({ premiumPct: 2.5, safety: 'clear', token: gapUp.token });
    expect(rows[4]).toMatchObject({
      token: buy.token,
      priceUsd: 594,
      premiumPct: -1,
      safety: 'clear',
    });
  });

  it('ignores the screener while the watchlist is there', () => {
    const rows = buildMarketRows({ watchlist: WATCHLIST, screener: [row('msft', 'stock')] }, []);
    expect(rows.map((r) => r.assetId)).not.toContain('msft');
  });

  it(`stops at ${MAX_MARKET_ROWS} rows`, () => {
    const many = Array.from({ length: MAX_MARKET_ROWS + 5 }, (_, i) =>
      asset(`a${i}`, [token(`M${i}`)]),
    );
    expect(buildMarketRows({ watchlist: many }, [])).toHaveLength(MAX_MARKET_ROWS);
  });
});

describe('rowToken', () => {
  it('prefers the display token, then a blocked token, then the deepest pool', () => {
    const shallow = token('S', { reserveUsd: 10 });
    const deep = token('D', { reserveUsd: 1_000 });
    const blocked = token('B', { safety: PAUSED, reserveUsd: 1 });
    expect(rowToken(asset('x', [shallow, deep], 'S'))?.mint).toBe('S');
    expect(rowToken(asset('x', [shallow, blocked, deep], null))?.mint).toBe('B');
    expect(rowToken(asset('x', [shallow, deep], null))?.mint).toBe('D');
    expect(rowToken(asset('x', [], null))).toBeNull();
  });
});

describe('buildMarketRows without the watchlist (screener fallback)', () => {
  it('keeps listed stocks and ETFs and joins the feed by asset', () => {
    const rows = buildMarketRows(
      {
        screener: [
          row('spy', 'etf'),
          row('gold', 'commodity'),
          row('paus', 'stock', 12),
          row('tsla', 'stock'),
        ],
      },
      [buy, alert, gapUp],
    );
    expect(rows.map((r) => r.assetId)).toEqual(['spy', 'paus', 'tsla']);
    expect(rows[0]).toMatchObject({
      token: buy.token,
      priceUsd: 594,
      premiumPct: -1,
      safety: 'clear',
    });
    expect(rows[1]).toMatchObject({ priceUsd: 12.5, safety: 'blocked' });
  });

  it('adds feed assets the screener page does not hold, and rows without feed data stay unknown', () => {
    const rows = buildMarketRows({ screener: [row('nvda', 'stock', 180)] }, [buy]);
    expect(rows.map((r) => r.assetId)).toEqual(['nvda', 'spy']);
    expect(rows[0]).toMatchObject({
      token: null,
      priceUsd: 180,
      premiumPct: null,
      safety: 'unknown',
    });
  });

  it('prefers a safety alert over a buy for the same asset', () => {
    const rows = buildMarketRows({ screener: [row('spy', 'etf')] }, [
      buy,
      { ...alert, assetId: 'spy' },
    ]);
    expect(rows[0]?.safety).toBe('blocked');
  });
});

describe('filterMarketRows', () => {
  const rows = buildMarketRows({ watchlist: WATCHLIST }, [buy, gapUp]);
  it.each([
    ['all', ['nvda', 'aapl', 'paus', 'tsla', 'spy']],
    ['discount', ['nvda', 'spy']],
    ['premium', ['aapl', 'tsla']],
    ['blocked', ['paus']],
  ] as const)('%s', (tab, ids) => {
    expect(filterMarketRows(rows, tab).map((r) => r.assetId)).toEqual(ids);
  });
});
