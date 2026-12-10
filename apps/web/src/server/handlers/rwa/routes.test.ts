import { ConfigError } from '@reiy/config';
import type { ReferencePriceAdapter } from '@reiy/core';
import type { Connection } from '@solana/web3.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServerDeps } from '@/server/deps';
import * as referencePriceRoute from '@/app/api/reference-price/[symbol]/route';
import * as assetChartRoute from '@/app/api/rwa/assets/[id]/chart/route';
import * as assetDetailRoute from '@/app/api/rwa/assets/[id]/route';
import * as assetTickersRoute from '@/app/api/rwa/assets/[id]/tickers/route';
import * as issuerRoute from '@/app/api/rwa/issuers/[id]/route';
import * as issuersRoute from '@/app/api/rwa/issuers/route';
import * as screenerRoute from '@/app/api/rwa/screener/route';
import * as tokenHoldersRoute from '@/app/api/rwa/tokens/[mint]/holders/route';
import * as tokenInfoRoute from '@/app/api/rwa/tokens/[mint]/info/route';
import * as tokenSafetyRoute from '@/app/api/rwa/tokens/[mint]/safety/route';
import * as tokenPricesRoute from '@/app/api/rwa/tokens/prices/route';
import * as walletBalancesRoute from '@/app/api/rwa/wallets/[address]/balances/route';
import * as walletPnlRoute from '@/app/api/rwa/wallets/[address]/pnl/route';
import * as watchlistRoute from '@/app/api/rwa/watchlist/route';
import { MINT, WALLET, fakeCoinGecko, get, readJson } from './testing';

const getServerDeps = vi.hoisted(() => vi.fn<() => ServerDeps>());
vi.mock('@/server/deps', () => ({ getServerDeps }));

/** Wires the route modules to fakes and checks they pass awaited params through. */
function fakeDeps() {
  const coingecko = fakeCoinGecko();
  const getAccountInfo = vi.fn<Connection['getAccountInfo']>().mockResolvedValue(null);
  const getQuote = vi.fn<ReferencePriceAdapter['getQuote']>();
  const deps = {
    coingecko,
    solana: { getAccountInfo } as unknown as Connection,
    referencePrice: { getQuote },
    now: () => 0,
  } as unknown as ServerDeps;
  getServerDeps.mockReturnValue(deps);
  return { coingecko, getAccountInfo, getQuote };
}

const params = <T>(value: T) => ({ params: Promise.resolve(value) });

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('route modules', () => {
  it.each([
    screenerRoute,
    issuersRoute,
    issuerRoute,
    assetDetailRoute,
    assetTickersRoute,
    assetChartRoute,
    tokenSafetyRoute,
    tokenInfoRoute,
    tokenHoldersRoute,
    tokenPricesRoute,
    walletBalancesRoute,
    walletPnlRoute,
    watchlistRoute,
    referencePriceRoute,
  ])('route %# is dynamic and runs on Node', (route) => {
    expect(route.dynamic).toBe('force-dynamic');
    expect(route.runtime).toBe('nodejs');
    expect(typeof route.GET).toBe('function');
  });

  it('screener and issuers call the client', async () => {
    const { coingecko } = fakeDeps();
    coingecko.rwaMarkets.mockResolvedValue([]);
    coingecko.rwaIssuersList.mockResolvedValue([]);

    expect((await screenerRoute.GET(get('/api/rwa/screener?page=2'))).status).toBe(200);
    expect(coingecko.rwaMarkets).toHaveBeenCalledWith({ per_page: 250, page: 2 });
    expect((await issuersRoute.GET(get('/api/rwa/issuers'))).status).toBe(200);
  });

  it('issuer route passes the awaited id', async () => {
    const { coingecko } = fakeDeps();
    coingecko.rwaIssuer.mockResolvedValue({ id: 'xstocks', name: 'xStocks' } as never);
    const response = await issuerRoute.GET(
      get('/api/rwa/issuers/xstocks'),
      params({ id: 'xstocks' }),
    );
    expect(response.status).toBe(200);
    expect(coingecko.rwaIssuer).toHaveBeenCalledWith('xstocks');
  });

  it('asset routes pass the awaited id', async () => {
    const { coingecko } = fakeDeps();
    coingecko.rwaDetail.mockResolvedValue({ id: 'nvidia' } as never);
    coingecko.rwaTickers.mockResolvedValue({ name: 'NVIDIA', tickers: [] });
    coingecko.rwaMarketChart.mockResolvedValue({
      tokenized_prices: [],
      tokenized_market_caps: [],
      tokenized_total_volumes: [],
    });

    const id = { id: 'nvidia' };
    expect((await assetDetailRoute.GET(get('/api/rwa/assets/nvidia'), params(id))).status).toBe(
      200,
    );
    expect(
      (await assetTickersRoute.GET(get('/api/rwa/assets/nvidia/tickers'), params(id))).status,
    ).toBe(200);
    expect(
      (await assetChartRoute.GET(get('/api/rwa/assets/nvidia/chart?days=max'), params(id))).status,
    ).toBe(200);
    expect(coingecko.rwaDetail).toHaveBeenCalledWith('nvidia');
    expect(coingecko.rwaTickers).toHaveBeenCalledWith('nvidia', { depth: true });
    expect(coingecko.rwaMarketChart).toHaveBeenCalledWith('nvidia', { days: 'max' });
  });

  it('token routes pass the awaited mint; prices reads the query', async () => {
    const { coingecko, getAccountInfo } = fakeDeps();
    coingecko.onchainTokenInfo.mockResolvedValue({ data: {} } as never);
    coingecko.onchainTopHolders.mockResolvedValue({ data: {} } as never);
    coingecko.onchainTokenPrices.mockResolvedValue({ token_prices: {}, total_reserve_in_usd: {} });

    const mint = { mint: MINT };
    const safety = await tokenSafetyRoute.GET(get(`/api/rwa/tokens/${MINT}/safety`), params(mint));
    expect(safety.status).toBe(404); // the fake RPC has no such account
    expect(getAccountInfo).toHaveBeenCalledOnce();

    const info = await tokenInfoRoute.GET(get(`/api/rwa/tokens/${MINT}/info`), params(mint));
    expect((await readJson(info)).attribution).toBe('Powered by CoinGecko API');
    const holders = await tokenHoldersRoute.GET(
      get(`/api/rwa/tokens/${MINT}/holders`),
      params(mint),
    );
    expect(holders.status).toBe(200);
    const prices = await tokenPricesRoute.GET(get(`/api/rwa/tokens/prices?mints=${MINT}`));
    expect(prices.status).toBe(200);
    expect(coingecko.onchainTokenPrices).toHaveBeenCalledWith([MINT]);
  });

  it('wallet routes pass the awaited address only', async () => {
    const { coingecko } = fakeDeps();
    coingecko.walletBalances.mockResolvedValue({ data: {} } as never);
    coingecko.walletPnl.mockResolvedValue({ data: {} } as never);

    const address = { address: WALLET };
    const balances = await walletBalancesRoute.GET(
      get(`/api/rwa/wallets/${WALLET}/balances`),
      params(address),
    );
    const pnl = await walletPnlRoute.GET(get(`/api/rwa/wallets/${WALLET}/pnl`), params(address));
    expect([balances.status, pnl.status]).toEqual([200, 200]);
    expect(coingecko.walletBalances.mock.calls).toEqual([[WALLET]]);
    expect(coingecko.walletPnl.mock.calls).toEqual([[WALLET]]);
  });

  it('reference price route passes the awaited symbol', async () => {
    const { getQuote } = fakeDeps();
    getQuote.mockResolvedValue({
      symbol: 'NVDA',
      priceUsd: 1,
      session: 'CLOSED',
      updatedAtIso: '2026-12-09T00:00:00.000Z',
      sourceProvider: 'finnhub_mvp',
    });
    const response = await referencePriceRoute.GET(
      get('/api/reference-price/NVDA'),
      params({ symbol: 'NVDA' }),
    );
    expect(response.status).toBe(200);
    expect(getQuote).toHaveBeenCalledWith('NVDA');
  });

  it('maps a config error from getServerDeps to 500 CONFIG_ERROR', async () => {
    getServerDeps.mockImplementation(() => {
      throw new ConfigError([{ variable: 'COINGECKO_API_KEY', problem: 'is missing' }]);
    });
    const response = await screenerRoute.GET(get('/api/rwa/screener'));

    expect(response.status).toBe(500);
    expect(await readJson(response)).toEqual({
      error: { code: 'CONFIG_ERROR', message: 'Server is not configured' },
    });
  });
});
