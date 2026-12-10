import { describe, expect, it } from 'vitest';
import { makeCommand } from '@/features/commands/testing';
import type { ScreenerRow } from './api';
import { buildMarketRows, filterMarketRows } from './markets';

const row = (id: string, asset_type: string, price = 100): ScreenerRow => ({
  id,
  asset_type,
  name: id,
  symbol: id.slice(0, 4),
  image: null,
  tokenized_market_data: { current_price: price },
});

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

describe('buildMarketRows', () => {
  it('keeps listed stocks and ETFs and joins the feed by asset', () => {
    const rows = buildMarketRows(
      [row('spy', 'etf'), row('gold', 'commodity'), row('paus', 'stock', 12), row('tsla', 'stock')],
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
    const rows = buildMarketRows([row('nvda', 'stock', 180)], [buy]);
    expect(rows.map((r) => r.assetId)).toEqual(['nvda', 'spy']);
    expect(rows[0]).toMatchObject({
      token: null,
      priceUsd: 180,
      premiumPct: null,
      safety: 'unknown',
    });
  });

  it('prefers a safety alert over a buy for the same asset', () => {
    const rows = buildMarketRows([row('spy', 'etf')], [buy, { ...alert, assetId: 'spy' }]);
    expect(rows[0]?.safety).toBe('blocked');
  });
});

describe('filterMarketRows', () => {
  const rows = buildMarketRows(
    [row('spy', 'etf'), row('paus', 'stock'), row('tsla', 'stock'), row('nvda', 'stock')],
    [buy, alert, gapUp],
  );
  it.each([
    ['all', ['spy', 'paus', 'tsla', 'nvda']],
    ['discount', ['spy']],
    ['premium', ['tsla']],
    ['blocked', ['paus']],
  ] as const)('%s', (tab, ids) => {
    expect(filterMarketRows(rows, tab).map((r) => r.assetId)).toEqual(ids);
  });
});
