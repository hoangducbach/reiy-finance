import type { OnchainPool, OnchainPoolOhlcvResponse } from '@reiy/coingecko';
import { UpstreamError } from '@reiy/core';
import type { ReferenceClose } from '@reiy/core';
import { describe, expect, it, vi } from 'vitest';
import {
  HISTORY_CANDLES,
  candlesToCloses,
  createPremiumHistoryLoader,
  deepestPool,
} from './history';
import { NVDAON, NVDAX, address } from './test-support';

const POOL_A = address(61);
const POOL_B = address(62);
/** Thursday 2026-12-10 03:00 UTC: today's candle (Dec 10) is still open. */
const NOW = Date.UTC(2026, 11, 10, 3, 0, 0);
const DAY_S = 24 * 60 * 60;

const pool = (address: string, reserve: string | null): OnchainPool => ({
  id: `solana_${address}`,
  type: 'pool',
  attributes: { address, name: 'NVDAx / USDC', reserve_in_usd: reserve },
});

/** Daily candles for Nov 24 … Dec 10 (newest first), each close at `close(date)`. */
function candles(close: (date: string) => number): OnchainPoolOhlcvResponse {
  const rows: number[][] = [];
  for (
    let day = Date.UTC(2026, 11, 10) / 1000;
    day >= Date.UTC(2026, 10, 24) / 1000;
    day -= DAY_S
  ) {
    const date = new Date(day * 1000).toISOString().slice(0, 10);
    const c = close(date);
    rows.push([day, c, c, c, c, 1000]);
  }
  return { data: { id: 'x', type: 'ohlcv_request_response', attributes: { ohlcv_list: rows } } };
}

/** NYSE weekdays Nov 24 … Dec 9 at $100 (Thanksgiving Nov 26 closed). */
function nyseCloses(): ReferenceClose[] {
  const closes: ReferenceClose[] = [];
  for (let t = Date.UTC(2026, 10, 24); t <= Date.UTC(2026, 11, 9); t += DAY_S * 1000) {
    const date = new Date(t).toISOString().slice(0, 10);
    const weekday = new Date(t).getUTCDay();
    if (weekday === 0 || weekday === 6 || date === '2026-11-26') continue;
    closes.push({ date, closeUsd: 100 });
  }
  return closes;
}

function setup(
  overrides: { pools?: OnchainPool[]; nyse?: () => Promise<Map<string, ReferenceClose[]>> } = {},
) {
  const coingecko = {
    onchainTokenPools: vi.fn(async (_mint: string) => ({
      data: overrides.pools ?? [pool(POOL_A, '100000'), pool(POOL_B, '900000.5')],
    })),
    onchainPoolOhlcv: vi.fn(async () =>
      // Alternates ±0.2% around the close; Dec 10 (open candle) at a 50% gap that must be ignored.
      candles((date) => (date === '2026-12-10' ? 150 : Number(date.slice(-1)) % 2 ? 100.2 : 99.8)),
    ),
  };
  const getDailyCloses = vi.fn(overrides.nyse ?? (async () => new Map([['NVDA', nyseCloses()]])));
  const log = vi.fn();
  const load = createPremiumHistoryLoader({
    coingecko,
    dailyCloses: { getDailyCloses },
    now: () => NOW,
    log,
  });
  return { load, coingecko, getDailyCloses, log };
}

describe('deepestPool', () => {
  it('picks the largest USD reserve and skips pools without an address', () => {
    expect(deepestPool([pool(POOL_A, '10'), pool(POOL_B, '20')])).toBe(POOL_B);
    expect(deepestPool([pool(POOL_A, null), pool('', '99')])).toBe(POOL_A);
    expect(deepestPool([])).toBeNull();
  });
});

describe('candlesToCloses', () => {
  it('maps the candle start to its UTC date and drops bad rows', () => {
    expect(
      candlesToCloses([
        [Date.UTC(2026, 11, 8) / 1000, 1, 1, 1, 99.5, 10],
        [Date.UTC(2026, 11, 7) / 1000, 1, 1, 1, 0, 10],
        [Number.NaN, 1, 1, 1, 5, 10],
        [Date.UTC(2026, 11, 6) / 1000],
      ]),
    ).toEqual([{ date: '2026-12-08', closeUsd: 99.5 }]);
  });
});

describe('createPremiumHistoryLoader', () => {
  it('makes one NYSE request for every ticker and aligns completed days only', async () => {
    const { load, coingecko, getDailyCloses } = setup();
    const result = await load([
      { mint: NVDAX, ticker: 'NVDA' },
      { mint: NVDAON, ticker: 'NVDA' },
    ]);
    expect(getDailyCloses).toHaveBeenCalledTimes(1);
    expect(getDailyCloses).toHaveBeenCalledWith(['NVDA']);
    expect(coingecko.onchainPoolOhlcv).toHaveBeenCalledWith(POOL_B, {
      timeframe: 'day',
      token: NVDAX,
      currency: 'usd',
      limit: HISTORY_CANDLES,
    });
    const premiums = result.get(NVDAX)!;
    // 11 NYSE sessions Nov 24 … Dec 9; the open Dec 10 candle is not one of them.
    expect(premiums).toHaveLength(11);
    for (const premium of premiums) expect(Math.abs(premium)).toBeCloseTo(0.2, 9);
    expect(result.get(NVDAON)).toEqual(premiums);
  });

  it('gives an empty history to tokens without a pool or without NYSE data', async () => {
    const { load, coingecko } = setup({ pools: [] });
    const result = await load([
      { mint: NVDAX, ticker: 'NVDA' },
      { mint: NVDAON, ticker: 'ABCD' },
      { mint: address(63), ticker: 'not a ticker' },
    ]);
    expect(result.get(NVDAX)).toEqual([]);
    expect(result.get(NVDAON)).toEqual([]);
    expect(result.get(address(63))).toEqual([]);
    expect(coingecko.onchainPoolOhlcv).not.toHaveBeenCalled();
  });

  it('leaves out tokens whose CoinGecko calls fail, so the hub retries them', async () => {
    const { load, coingecko, log } = setup();
    coingecko.onchainTokenPools.mockRejectedValueOnce(
      new UpstreamError('coingecko', 429, 'GET /onchain/... failed with HTTP 429'),
    );
    const result = await load([{ mint: NVDAX, ticker: 'NVDA' }]);
    expect(result.has(NVDAX)).toBe(false);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('HTTP 429'));
  });

  it('returns nothing when the NYSE history fails, without calling CoinGecko', async () => {
    const { load, coingecko, log } = setup({
      nyse: async () => {
        throw new UpstreamError('marketstack', 429, 'eod history rejected (HTTP 429, x)');
      },
    });
    const result = await load([{ mint: NVDAX, ticker: 'NVDA' }]);
    expect(result.size).toBe(0);
    expect(coingecko.onchainTokenPools).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(expect.stringContaining('NYSE close history unavailable'));
  });
});
