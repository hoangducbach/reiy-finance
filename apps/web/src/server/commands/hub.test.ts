import { MIN_DISPLAY_MS } from '@reiy/core';
import type { Command, CommandRemoval, ReferencePriceQuote, TokenSafetyReport } from '@reiy/core';
import { inspectRwaMintSafetyMany } from '@reiy/solana';
import { PublicKey } from '@solana/web3.js';
import type { AccountInfo } from '@solana/web3.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSafetyHub } from '@/server/streams/safety';
import { DEMO_ASSET_ID } from './demo';
import { createCommandHub } from './hub';
import type { CommandHubSettings, CommandListener } from './hub';
import type { PremiumHistoryLoader } from './history';
import {
  ASSET_ID,
  NVDAON,
  NVDAX,
  NVIDIA_TOKENS,
  BEFORE_OPEN_MS,
  PRE_MARKET_MS,
  REGULAR_SESSION_MS,
  TAKER,
  address,
  eodQuote,
  fakeCoinGecko,
  fakePriceHub,
  fakeSafetyHub,
  nvidiaDetail,
  pausedReport,
  safeReport,
} from './test-support';
import type { FakeMarket } from './test-support';

const BUY_ID = `buy_below_reference:${ASSET_ID}:${NVDAX}`;
const BUY_TITLE = 'Buy NVIDIA 1.0% below the NYSE close of Dec 8, through NVDAx';
const DEMO_MINT = address(41);
const DEMO_BUY_ID = `buy_below_reference:${DEMO_ASSET_ID}:${DEMO_MINT}`;
const DEMO_ALERT_ID = `safety_alert:${DEMO_ASSET_ID}:${DEMO_MINT}`;

function recorder() {
  const upserts: Command[] = [];
  const removals: CommandRemoval[] = [];
  const listener: CommandListener = {
    onUpsert: (command) => upserts.push(command),
    onRemove: (removal) => removals.push(removal),
  };
  return { listener, upserts, removals };
}

function setup(
  options: {
    market?: Partial<FakeMarket>;
    reports?: Record<string, TokenSafetyReport>;
    quote?: (symbol: string) => Promise<ReferencePriceQuote>;
    settings?: Partial<CommandHubSettings>;
    /** Turns demo mode on with this devnet report for the demo mint (`null`: no account). */
    demoReport?: TokenSafetyReport | null;
    premiumHistory?: PremiumHistoryLoader;
  } = {},
) {
  const market: FakeMarket = {
    details: [nvidiaDetail(NVIDIA_TOKENS)],
    // NVDAx 1% below the $100 close; NVDAon at the close.
    prices: { [NVDAX]: '99', [NVDAON]: '100' },
    reserves: { [NVDAX]: '1000000', [NVDAON]: '2000000' },
    wallets: {},
    ...options.market,
  };
  const coingecko = fakeCoinGecko(market);
  const priceHub = fakePriceHub();
  const safetyHub = fakeSafetyHub(
    options.reports ?? { [NVDAX]: safeReport(NVDAX), [NVDAON]: safeReport(NVDAON) },
  );
  const inspectSafetyMany = vi.fn(
    async (mints: readonly string[]) =>
      new Map(mints.map((mint) => [mint, { ok: true as const, report: safeReport(mint) }])),
  );
  const getQuote = vi.fn(options.quote ?? (async (symbol: string) => eodQuote(symbol, 100)));
  const log = vi.fn();
  const devnetSafetyHub = fakeSafetyHub(
    options.demoReport ? { [DEMO_MINT]: options.demoReport } : {},
  );
  const hub = createCommandHub({
    coingecko,
    referencePrice: { getQuote },
    priceHub: priceHub.hub,
    safetyHub: safetyHub.hub,
    inspectSafetyMany,
    now: () => Date.now(),
    settings: options.settings,
    log,
    ...(options.premiumHistory && { premiumHistory: options.premiumHistory }),
    ...(options.demoReport !== undefined && {
      demo: {
        settings: { mint: DEMO_MINT, priceUsd: 99, referenceUsd: 100 },
        safetyHub: devnetSafetyHub.hub,
      },
    }),
  });
  return {
    hub,
    market,
    coingecko,
    priceHub,
    safetyHub,
    devnetSafetyHub,
    inspectSafetyMany,
    getQuote,
    log,
  };
}

beforeEach(() => {
  vi.useFakeTimers({ now: PRE_MARKET_MS });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('command hub: feed', () => {
  it('starts on the first subscriber and gives it the evaluated snapshot', async () => {
    const { hub, coingecko, priceHub, getQuote } = setup();
    expect(hub.stats.running).toBe(false);
    expect(hub.peekAsset(ASSET_ID)).toBeNull();

    const subscription = await hub.subscribe(recorder().listener);

    expect(hub.stats).toMatchObject({ running: true, listeners: 1, watchlist: 1 });
    expect(subscription.snapshot.map((c) => [c.id, c.title])).toEqual([[BUY_ID, BUY_TITLE]]);
    expect(subscription.snapshot[0]).toMatchObject({
      action: { kind: 'buy', suggestedAmountUsd: '20' },
      metrics: {
        priceUsd: 99,
        referenceCloseUsd: 100,
        reserveUsd: 1_000_000,
        session: 'PRE_MARKET',
      },
    });
    expect(coingecko.onchainTokenPrices).toHaveBeenCalledWith([NVDAX, NVDAON]);
    expect(priceHub.subscribe).toHaveBeenCalledWith([NVDAON, NVDAX].sort(), expect.anything());
    expect(getQuote).toHaveBeenCalledWith('NVDA');
    expect(hub.peekAsset(ASSET_ID)).toMatchObject({
      session: 'PRE_MARKET',
      asset: { assetId: ASSET_ID, ticker: 'NVDA', reference: { closeUsd: 100 } },
    });
    subscription.unsubscribe();
  });

  it('recomputes once per debounce window and broadcasts upserts', async () => {
    const { hub, priceHub } = setup();
    const first = recorder();
    const sub = await hub.subscribe(first.listener);

    priceHub.push(NVDAX, 98.9);
    priceHub.push(NVDAX, 98.8);
    priceHub.push(NVDAX, 98.7);
    await vi.advanceTimersByTimeAsync(249);
    expect(first.upserts).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);

    expect(first.upserts).toHaveLength(1);
    expect(first.upserts[0]).toMatchObject({
      id: BUY_ID,
      title: 'Buy NVIDIA 1.3% below the NYSE close of Dec 8, through NVDAx',
      metrics: { priceUsd: 98.7 },
    });

    // A later subscriber gets the current state as its snapshot, not the old one.
    const second = await hub.subscribe(recorder().listener);
    expect(second.snapshot[0]?.metrics.priceUsd).toBe(98.7);
    sub.unsubscribe();
    second.unsubscribe();
  });

  it('removes a command whose trigger is gone after its minimum display time', async () => {
    const { hub, priceHub } = setup();
    const events = recorder();
    const sub = await hub.subscribe(events.listener);

    // 0.4% below the close: under the 0.5% exit threshold.
    priceHub.push(NVDAX, 99.6);
    await vi.advanceTimersByTimeAsync(300);
    expect(events.removals).toEqual([]);

    await vi.advanceTimersByTimeAsync(MIN_DISPLAY_MS);
    expect(events.removals).toEqual([{ id: BUY_ID, reason: 'TRIGGER_GONE' }]);
    sub.unsubscribe();
  });

  it('turns a safety push into an immediate removal and a safety alert', async () => {
    const { hub, safetyHub } = setup();
    const events = recorder();
    const sub = await hub.subscribe(events.listener);

    safetyHub.push(pausedReport(NVDAX));
    await vi.advanceTimersByTimeAsync(250);

    expect(events.removals).toEqual([{ id: BUY_ID, reason: 'TOKEN_BLOCKED' }]);
    expect(events.upserts.map((c) => [c.type, c.title])).toEqual([
      ['safety_alert', 'NVDAx is paused by its issuer — trading is blocked'],
    ]);
    sub.unsubscribe();
  });

  it('shows CoinGecko lowercase token symbols as NVDAx and NVDAon', async () => {
    const { hub } = setup({
      market: {
        details: [
          nvidiaDetail([
            { mint: NVDAX, symbol: 'nvdax', issuer: 'xstocks-ecosystem' },
            { mint: NVDAON, symbol: 'nvdaon', issuer: 'ondo-tokenized-assets' },
          ]),
        ],
      },
    });
    const sub = await hub.subscribe(recorder().listener);
    expect(sub.snapshot.map((c) => [c.token.symbol, c.title])).toEqual([['NVDAx', BUY_TITLE]]);
    const view = await hub.readWatchlist();
    expect(view?.assets[0]?.tokens.map((t) => t.symbol)).toEqual(['NVDAx', 'NVDAon']);
    sub.unsubscribe();
  });

  it('gives no buy command during the regular session', async () => {
    vi.setSystemTime(REGULAR_SESSION_MS);
    const { hub } = setup();
    const sub = await hub.subscribe(recorder().listener);
    expect(sub.snapshot).toEqual([]);
    expect(hub.peekAsset(ASSET_ID)?.session).toBe('REGULAR');
    sub.unsubscribe();
  });

  it('removes buy commands within a minute of the opening bell, without waiting', async () => {
    vi.setSystemTime(BEFORE_OPEN_MS);
    const { hub } = setup();
    const events = recorder();
    const sub = await hub.subscribe(events.listener);
    expect(sub.snapshot.map((c) => c.id)).toEqual([BUY_ID]);

    // 09:30 New York; the session is re-read at least once per refresh (60 s).
    await vi.advanceTimersByTimeAsync(60_000);
    expect(events.removals).toEqual([]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(events.removals).toEqual([{ id: BUY_ID, reason: 'MARKET_OPEN' }]);
    expect(events.upserts).toEqual([]);
    sub.unsubscribe();
  });

  it('gives an asset no reference without an end-of-day close', async () => {
    const live = setup({
      quote: async (symbol) => ({ ...eodQuote(symbol, 100), priceKind: 'last' }),
    });
    expect((await live.hub.subscribe(recorder().listener)).snapshot).toEqual([]);
    expect(live.hub.peekAsset(ASSET_ID)?.asset.reference).toBeNull();

    const failing = setup({ quote: async () => Promise.reject(new Error('feed down')) });
    expect((await failing.hub.subscribe(recorder().listener)).snapshot).toEqual([]);
    live.hub.close();
    failing.hub.close();
  });

  it('refreshes the watchlist, prices and reserves every minute and keeps the last watchlist on failure', async () => {
    const { hub, coingecko, market, log } = setup();
    const events = recorder();
    const sub = await hub.subscribe(events.listener);
    expect(coingecko.onchainTokenPrices).toHaveBeenCalledTimes(1);

    coingecko.rwaMarkets.mockRejectedValue(new Error('down'));
    market.prices[NVDAX] = '98';
    await vi.advanceTimersByTimeAsync(60_000 + 250);

    expect(log).toHaveBeenCalledWith(expect.stringContaining('watchlist refresh failed'));
    expect(hub.stats.watchlist).toBe(1);
    expect(coingecko.onchainTokenPrices).toHaveBeenCalledTimes(2);
    // No live tick for NVDAx yet, so the REST price is used.
    expect(events.upserts.at(-1)?.metrics.priceUsd).toBe(98);
    sub.unsubscribe();
  });

  it('waits at most readyTimeoutMs for the first evaluation', async () => {
    const { hub, coingecko } = setup({ settings: { readyTimeoutMs: 1_000 } });
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const rwaMarkets = coingecko.rwaMarkets.getMockImplementation()!;
    coingecko.rwaMarkets.mockImplementation(async (params) => {
      await gate;
      return rwaMarkets(params);
    });
    const events = recorder();
    const pending = hub.subscribe(events.listener);
    await vi.advanceTimersByTimeAsync(1_000);
    const sub = await pending;
    expect(sub.snapshot).toEqual([]);

    release();
    await vi.advanceTimersByTimeAsync(300);
    expect(events.upserts.map((c) => c.id)).toEqual([BUY_ID]);
    sub.unsubscribe();
  });
});

describe('command hub: premium history (spec §8.6)', () => {
  /** Ten calm sessions around the close: a 1% discount is far outside them. */
  const CALM = [0.2, -0.2, 0.2, -0.2, 0.2, -0.2, 0.2, -0.2, 0.2, -0.2];

  it('loads deep tokens once and gives the buy command a confidence and a size', async () => {
    const premiumHistory = vi.fn<PremiumHistoryLoader>(
      async (requests) => new Map(requests.map((r) => [r.mint, CALM])),
    );
    const { hub } = setup({ premiumHistory });
    const subscription = await hub.subscribe(recorder().listener);

    expect(premiumHistory).toHaveBeenCalledTimes(1);
    expect(premiumHistory.mock.calls[0]?.[0]).toEqual([
      { mint: NVDAX, ticker: 'NVDA' },
      { mint: NVDAON, ticker: 'NVDA' },
    ]);
    expect(subscription.snapshot[0]?.metrics).toMatchObject({
      maxSizeUsd: 2_500,
      confidence: { level: 'rare', sessions: 10, percentile: 100 },
    });

    // Refreshes within the same UTC day do not reload it.
    await vi.advanceTimersByTimeAsync(3 * 60_000);
    expect(premiumHistory).toHaveBeenCalledTimes(1);
    subscription.unsubscribe();
  });

  it('reloads on the next UTC day', async () => {
    const premiumHistory = vi.fn<PremiumHistoryLoader>(
      async (requests) => new Map(requests.map((r) => [r.mint, CALM])),
    );
    const { hub } = setup({ premiumHistory });
    const subscription = await hub.subscribe(recorder().listener);
    // 13:00 UTC → past midnight UTC.
    await vi.advanceTimersByTimeAsync(11 * 60 * 60_000 + 60_000);
    expect(premiumHistory.mock.calls.length).toBeGreaterThanOrEqual(2);
    subscription.unsubscribe();
  });

  it('skips shallow tokens and retries a failed token after historyRetryMs only', async () => {
    const premiumHistory = vi.fn<PremiumHistoryLoader>(async () => new Map());
    const { hub } = setup({
      premiumHistory,
      market: { reserves: { [NVDAX]: '1000000', [NVDAON]: '1000' } },
      settings: { historyRetryMs: 5 * 60_000 },
    });
    const { listener, upserts } = recorder();
    const subscription = await hub.subscribe(listener);
    expect(premiumHistory.mock.calls[0]?.[0]).toEqual([{ mint: NVDAX, ticker: 'NVDA' }]);
    expect(subscription.snapshot[0]?.metrics.confidence).toBeNull();

    await vi.advanceTimersByTimeAsync(4 * 60_000);
    expect(premiumHistory).toHaveBeenCalledTimes(1);
    premiumHistory.mockImplementation(
      async (requests) => new Map(requests.map((r) => [r.mint, CALM])),
    );
    await vi.advanceTimersByTimeAsync(60_000 + 300);
    expect(premiumHistory).toHaveBeenCalledTimes(2);
    expect(upserts.at(-1)?.metrics.confidence?.level).toBe('rare');
    subscription.unsubscribe();
  });

  it('keeps the feed working when the loader throws', async () => {
    const premiumHistory = vi.fn<PremiumHistoryLoader>(async () => {
      throw new Error('boom');
    });
    const { hub, log } = setup({ premiumHistory });
    const subscription = await hub.subscribe(recorder().listener);
    expect(subscription.snapshot.map((c) => c.id)).toEqual([BUY_ID]);
    expect(subscription.snapshot[0]?.metrics.confidence).toBeNull();
    expect(log).toHaveBeenCalledWith(expect.stringContaining('premium history failed'));
    subscription.unsubscribe();
  });

  it('gives buy commands no confidence without a loader', async () => {
    const { hub } = setup();
    const subscription = await hub.subscribe(recorder().listener);
    expect(subscription.snapshot[0]?.metrics.confidence).toBeNull();
    expect(subscription.snapshot[0]?.metrics.maxSizeUsd).toBe(2_500);
    subscription.unsubscribe();
  });
});

describe('command hub: lifecycle', () => {
  it('releases every upstream subscription and timer when the last subscriber leaves', async () => {
    const { hub, priceHub, safetyHub } = setup();
    const a = await hub.subscribe(recorder().listener);
    const b = await hub.subscribe(recorder().listener);

    a.unsubscribe();
    a.unsubscribe();
    expect(hub.stats.running).toBe(true);
    expect(priceHub.unsubscribe).not.toHaveBeenCalled();

    b.unsubscribe();
    expect(hub.stats).toMatchObject({ running: false, listeners: 0, liveSafety: 0, watchlist: 0 });
    expect(priceHub.unsubscribe).toHaveBeenCalledTimes(1);
    expect(safetyHub.unsubscribe).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
    expect(hub.peekAsset(ASSET_ID)).toBeNull();

    // A new subscriber starts a fresh run.
    const c = await hub.subscribe(recorder().listener);
    expect(c.snapshot.map((command) => command.id)).toEqual([BUY_ID]);
    c.unsubscribe();
  });

  it('caps live safety subscriptions at the deepest display-eligible tokens and polls the rest', async () => {
    const shallow = address(31);
    const { hub, safetyHub, inspectSafetyMany } = setup({
      market: {
        details: [
          nvidiaDetail([...NVIDIA_TOKENS, { mint: shallow, symbol: 'NVDAs', issuer: 'other' }]),
        ],
        prices: { [NVDAX]: '99', [NVDAON]: '100', [shallow]: '98' },
        reserves: { [NVDAX]: '1000000', [NVDAON]: '2000000', [shallow]: '100' },
      },
      settings: { maxLiveSafety: 1 },
    });
    const sub = await hub.subscribe(recorder().listener);

    expect(safetyHub.subscribe.mock.calls.map(([mint]) => mint)).toEqual([NVDAON]);
    // Every due token shares one batched read.
    expect(inspectSafetyMany.mock.calls.map(([mints]) => [...mints].sort())).toEqual([
      [NVDAX, shallow].sort(),
    ]);
    expect(hub.stats.liveSafety).toBe(1);

    // Polls are not repeated on the 1-minute refresh, only after 5 minutes.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(inspectSafetyMany).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(4 * 60_000);
    expect(inspectSafetyMany).toHaveBeenCalledTimes(2);
    sub.unsubscribe();
  });

  it('rejects subscriptions after close', async () => {
    const { hub } = setup();
    await hub.subscribe(recorder().listener);
    hub.close();
    expect(hub.stats.running).toBe(false);
    await expect(hub.subscribe(recorder().listener)).rejects.toThrow('closed');
  });
});

describe('command hub: watchlist reads', () => {
  it('starts a cold hub, reads the whole watchlist from memory and keeps it warm for the lease', async () => {
    const { hub, coingecko } = setup({ settings: { watchlistLeaseMs: 30_000 } });
    const view = await hub.readWatchlist();

    expect(view).toMatchObject({
      session: 'PRE_MARKET',
      updatedAtMs: PRE_MARKET_MS,
      assets: [
        {
          assetId: ASSET_ID,
          ticker: 'NVDA',
          reference: { closeUsd: 100, date: '2026-12-08' },
          tokens: [
            { mint: NVDAX, priceUsd: 99, reserveUsd: 1_000_000, safety: { canTrade: true } },
            { mint: NVDAON, priceUsd: 100, reserveUsd: 2_000_000, safety: { canTrade: true } },
          ],
        },
      ],
    });
    expect(hub.stats).toMatchObject({ running: true, listeners: 0 });
    const marketCalls = coingecko.rwaMarkets.mock.calls.length;

    // A warm read makes no upstream call and extends the lease.
    await vi.advanceTimersByTimeAsync(20_000);
    await hub.readWatchlist();
    expect(coingecko.rwaMarkets).toHaveBeenCalledTimes(marketCalls);
    expect(coingecko.onchainTokenPrices).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(hub.stats.running).toBe(true);

    await vi.advanceTimersByTimeAsync(10_000);
    expect(hub.stats.running).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('follows live prices and safety between refreshes', async () => {
    const { hub, priceHub, safetyHub } = setup();
    const sub = await hub.subscribe(recorder().listener);
    priceHub.push(NVDAX, 98.5);
    safetyHub.push(pausedReport(NVDAON));

    const view = await hub.readWatchlist();
    expect(view?.assets[0]?.tokens).toMatchObject([
      { mint: NVDAX, priceUsd: 98.5 },
      { mint: NVDAON, safety: { canTrade: false, blockReason: 'MINT_PAUSED_BY_ISSUER' } },
    ]);
    sub.unsubscribe();
    // The read's lease still holds the hub after the last stream subscriber left.
    expect(hub.stats.running).toBe(true);
    hub.close();
    expect(hub.stats.running).toBe(false);
  });

  it('resolves null when the first evaluation takes longer than readyTimeoutMs', async () => {
    const { hub, coingecko } = setup({ settings: { readyTimeoutMs: 1_000 } });
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const rwaMarkets = coingecko.rwaMarkets.getMockImplementation()!;
    coingecko.rwaMarkets.mockImplementation(async (params) => {
      await gate;
      return rwaMarkets(params);
    });

    const pending = hub.readWatchlist();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await pending).toBeNull();

    release();
    await vi.advanceTimersByTimeAsync(300);
    expect((await hub.readWatchlist())?.assets.map((a) => a.assetId)).toEqual([ASSET_ID]);
    hub.close();
  });

  it('leaves the devnet demo asset out', async () => {
    const { hub } = setup({ demoReport: safeReport(DEMO_MINT) });
    const sub = await hub.subscribe(recorder().listener);
    expect(sub.snapshot[0]?.assetId).toBe(DEMO_ASSET_ID);
    expect((await hub.readWatchlist())?.assets.map((a) => a.assetId)).toEqual([ASSET_ID]);
    hub.close();
  });

  it('rejects reads after close', async () => {
    const { hub } = setup();
    hub.close();
    await expect(hub.readWatchlist()).rejects.toThrow('closed');
  });
});

describe('command hub: wallet overlays', () => {
  const held = { [TAKER]: { [NVDAON]: ['2', '90'] as [string, string] } };

  it('adds take-profit commands for the wallet only', async () => {
    const { hub, coingecko } = setup({ market: { wallets: held } });
    const shared = await hub.subscribe(recorder().listener);
    const personal = await hub.subscribe(recorder().listener, { wallet: TAKER });

    expect(coingecko.walletBalances).toHaveBeenCalledWith(TAKER);
    expect(coingecko.walletPnl).toHaveBeenCalledWith(TAKER);
    expect(shared.snapshot.map((c) => c.type)).toEqual(['buy_below_reference']);
    expect(personal.snapshot.map((c) => [c.type, c.title])).toEqual([
      ['take_profit', 'You are up 11.1% on NVIDIA — sell half?'],
      ['buy_below_reference', BUY_TITLE],
    ]);
    expect(hub.stats.overlays).toBe(1);

    personal.unsubscribe();
    expect(hub.stats.overlays).toBe(0);
    expect(hub.stats.running).toBe(true);
    shared.unsubscribe();
  });

  it('follows live prices and refreshes holdings every minute', async () => {
    const { hub, coingecko, priceHub, market } = setup({ market: { wallets: held } });
    const events = recorder();
    const sub = await hub.subscribe(events.listener, { wallet: TAKER });

    // 94.5 / 90 = +5%: still a take-profit, with the new number.
    priceHub.push(NVDAON, 94.5);
    await vi.advanceTimersByTimeAsync(250);
    expect(events.upserts.map((c) => c.title)).toContain('You are up 5.0% on NVIDIA — sell half?');

    market.wallets = {};
    await vi.advanceTimersByTimeAsync(60_000 + 250);
    expect(coingecko.walletBalances).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(MIN_DISPLAY_MS);
    expect(events.removals).toContainEqual({
      id: `take_profit:${ASSET_ID}:${NVDAON}`,
      reason: 'TRIGGER_GONE',
    });
    sub.unsubscribe();
  });

  it(`serves the shared feed once maxWalletOverlays wallets have overlays`, async () => {
    const other = address(41);
    const { hub, log } = setup({
      market: { wallets: { ...held, [other]: held[TAKER]! } },
      settings: { maxWalletOverlays: 1 },
    });
    const first = await hub.subscribe(recorder().listener, { wallet: TAKER });
    const second = await hub.subscribe(recorder().listener, { wallet: other });

    expect(hub.stats.overlays).toBe(1);
    expect(first.snapshot.map((c) => c.type)).toContain('take_profit');
    expect(second.snapshot.map((c) => c.type)).toEqual(['buy_below_reference']);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('wallet overlays in use'));

    // The same wallet again shares its overlay.
    const again = await hub.subscribe(recorder().listener, { wallet: TAKER });
    expect(hub.stats.overlays).toBe(1);
    for (const sub of [first, second, again]) sub.unsubscribe();
    expect(hub.stats.running).toBe(false);
  });
});

describe('command hub: devnet demo', () => {
  it('adds the demo asset first, with fixed numbers and the latest published NYSE close date', async () => {
    const { hub, coingecko, priceHub, safetyHub, devnetSafetyHub } = setup({
      demoReport: safeReport(DEMO_MINT),
    });
    const sub = await hub.subscribe(recorder().listener);

    expect(sub.snapshot.map((c) => c.id)).toEqual([DEMO_BUY_ID, BUY_ID]);
    expect(sub.snapshot[0]).toMatchObject({
      assetName: 'Reiy Demo Stock (devnet)',
      token: { mint: DEMO_MINT, symbol: 'DEMOx', issuerId: 'reiy-demo' },
      // Tuesday 11:00 New York: the latest published close is Monday's.
      title: 'Buy Reiy Demo Stock (devnet) 1.0% below the NYSE close of Dec 7, through DEMOx',
      metrics: { priceUsd: 99, referenceCloseUsd: 100, referenceDate: '2026-12-07' },
    });
    // Devnet only: never priced through CoinGecko, never read by the mainnet safety hub.
    expect(devnetSafetyHub.subscribe.mock.calls.map(([mint]) => mint)).toEqual([DEMO_MINT]);
    expect(safetyHub.subscribe.mock.calls.map(([mint]) => mint)).not.toContain(DEMO_MINT);
    expect(coingecko.onchainTokenPrices).toHaveBeenCalledWith([NVDAX, NVDAON]);
    expect(priceHub.subscribe.mock.calls[0]?.[0]).not.toContain(DEMO_MINT);
    expect(hub.stats.watchlist).toBe(1);
    sub.unsubscribe();
  });

  it('keeps the demo command first when the feed is full of better-scored commands', async () => {
    const tokens = [1, 2, 3, 4, 5].map((n) => ({
      mint: address(50 + n),
      symbol: `S${n}x`,
      issuer: 'xstocks-ecosystem',
    }));
    const details = tokens.map((token, i) => ({
      ...nvidiaDetail([token]),
      id: `stock-${i + 1}`,
      symbol: `s${i + 1}`,
    }));
    const { hub } = setup({
      demoReport: safeReport(DEMO_MINT),
      reports: Object.fromEntries(tokens.map((t) => [t.mint, safeReport(t.mint)])),
      market: {
        details,
        // 5% below the close with deep reserves: every one outscores the demo's 1%.
        prices: Object.fromEntries(tokens.map((t) => [t.mint, '95'])),
        reserves: Object.fromEntries(tokens.map((t) => [t.mint, '5000000'])),
      },
    });
    const sub = await hub.subscribe(recorder().listener);
    expect(sub.snapshot).toHaveLength(5);
    expect(sub.snapshot[0]?.id).toBe(DEMO_BUY_ID);
    sub.unsubscribe();
  });

  it('flips to a safety alert one debounce after the devnet pause, and back on resume', async () => {
    const { hub, devnetSafetyHub } = setup({ demoReport: safeReport(DEMO_MINT) });
    const events = recorder();
    const sub = await hub.subscribe(events.listener);

    devnetSafetyHub.push(pausedReport(DEMO_MINT));
    await vi.advanceTimersByTimeAsync(250);
    expect(events.removals).toEqual([{ id: DEMO_BUY_ID, reason: 'TOKEN_BLOCKED' }]);
    expect(events.upserts.map((c) => [c.id, c.title])).toEqual([
      [DEMO_ALERT_ID, 'DEMOx is paused by its issuer — trading is blocked'],
    ]);
    const paused = await hub.subscribe(recorder().listener);
    expect(paused.snapshot.map((c) => c.id)).toEqual([DEMO_ALERT_ID, BUY_ID]);
    paused.unsubscribe();

    // Resume: the buy is back at once; the alert leaves after its minimum display time.
    devnetSafetyHub.push(safeReport(DEMO_MINT));
    await vi.advanceTimersByTimeAsync(250);
    expect(events.upserts.at(-1)?.id).toBe(DEMO_BUY_ID);
    await vi.advanceTimersByTimeAsync(MIN_DISPLAY_MS);
    expect(events.removals.at(-1)).toEqual({ id: DEMO_ALERT_ID, reason: 'TRIGGER_GONE' });
    const resumed = await hub.subscribe(recorder().listener);
    expect(resumed.snapshot.map((c) => c.id)).toEqual([DEMO_BUY_ID, BUY_ID]);
    resumed.unsubscribe();
    sub.unsubscribe();
  });

  it('starts paused when the mint is paused at subscribe time', async () => {
    const { hub } = setup({ demoReport: pausedReport(DEMO_MINT) });
    const sub = await hub.subscribe(recorder().listener);
    expect(sub.snapshot.map((c) => c.id)).toEqual([DEMO_ALERT_ID, BUY_ID]);
    sub.unsubscribe();
  });

  it('leaves the demo out while devnet fails and retries at the next refresh', async () => {
    const { hub, devnetSafetyHub, log } = setup({ demoReport: null });
    const events = recorder();
    const sub = await hub.subscribe(events.listener);
    expect(sub.snapshot.map((c) => c.id)).toEqual([BUY_ID]);
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining(`devnet demo safety subscription failed for ${DEMO_MINT}`),
    );

    devnetSafetyHub.push(safeReport(DEMO_MINT));
    await vi.advanceTimersByTimeAsync(60_000 + 250);
    expect(devnetSafetyHub.subscribe).toHaveBeenCalledTimes(2);
    expect(events.upserts.map((c) => c.id)).toContain(DEMO_BUY_ID);
    sub.unsubscribe();
  });

  it('releases the devnet subscription when the last subscriber leaves', async () => {
    const { hub, devnetSafetyHub } = setup({ demoReport: safeReport(DEMO_MINT) });
    const sub = await hub.subscribe(recorder().listener);
    sub.unsubscribe();
    expect(devnetSafetyHub.unsubscribe).toHaveBeenCalledWith(DEMO_MINT);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('command hub: Solana RPC rate limit', () => {
  /** Requests the fake RPC serves at once before it answers 429, like a per-second plan. */
  const RPC_LIMIT = 4;
  const MINT_COUNT = 30;
  const LIVE_COUNT = 20;

  const TOKEN_PROGRAM_ID = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');

  /** A legacy SPL Token mint: 82 bytes, decimals at 44, initialized at 45. */
  function legacyMint(): AccountInfo<Buffer> {
    const data = Buffer.alloc(82);
    data.writeUInt8(6, 44);
    data.writeUInt8(1, 45);
    return { owner: TOKEN_PROGRAM_ID, data, executable: false, lamports: 1 };
  }

  /** Every HTTP call takes 10 ms; above RPC_LIMIT calls in flight it rejects with 429. */
  function rateLimitedRpc() {
    let inFlight = 0;
    const stats = { maxInFlight: 0, requests: 0, rejected: 0 };
    async function call<T>(result: () => T): Promise<T> {
      inFlight += 1;
      stats.requests += 1;
      stats.maxInFlight = Math.max(stats.maxInFlight, inFlight);
      try {
        await new Promise((resolve) => setTimeout(resolve, 10));
        if (inFlight > RPC_LIMIT) {
          stats.rejected += 1;
          throw new Error('429 Too Many Requests');
        }
        return result();
      } finally {
        inFlight -= 1;
      }
    }
    let nextId = 1;
    const connection = {
      getAccountInfo: vi.fn(async () => call(legacyMint)),
      getMultipleAccountsInfo: vi.fn(async (keys: PublicKey[]) => call(() => keys.map(legacyMint))),
      onAccountChange: vi.fn(() => nextId++),
      removeAccountChangeListener: vi.fn(async () => {}),
    };
    return { connection, stats };
  }

  // poll: one batched read for the polled mints and one shared by every live subscription.
  // subscribe: one batched read for the polled mints and one read per live subscription.
  it.each([
    { transport: 'poll' as const, requests: 2 },
    { transport: 'subscribe' as const, requests: LIVE_COUNT + 1 },
  ])(
    'reads the safety of a 30-mint watchlist without bursting past the RPC limit ($transport)',
    async ({ transport, requests }) => {
      const mints = Array.from({ length: MINT_COUNT }, (_, i) => address(100 + i));
      const rpc = rateLimitedRpc();
      const safetyHub = createSafetyHub({
        transport,
        connection: rpc.connection,
        now: () => Date.now(),
      });
      const hub = createCommandHub({
        coingecko: fakeCoinGecko({
          details: [
            nvidiaDetail(mints.map((mint, i) => ({ mint, symbol: `T${i}`, issuer: 'issuer' }))),
          ],
          prices: Object.fromEntries(mints.map((mint) => [mint, '99'])),
          // The deepest LIVE_COUNT tokens get live subscriptions; the rest are polled.
          reserves: Object.fromEntries(
            mints.map((mint, i) => [mint, i < LIVE_COUNT ? '1000000' : '100']),
          ),
          wallets: {},
        }),
        referencePrice: { getQuote: async (symbol) => eodQuote(symbol, 100) },
        priceHub: fakePriceHub().hub,
        safetyHub,
        inspectSafetyMany: (batch) => inspectRwaMintSafetyMany(rpc.connection, batch),
        now: () => Date.now(),
        log: () => {},
      });

      const pending = hub.subscribe(recorder().listener);
      await vi.advanceTimersByTimeAsync(1_000);
      const sub = await pending;

      expect(rpc.stats.rejected).toBe(0);
      expect(rpc.stats.maxInFlight).toBeLessThanOrEqual(RPC_LIMIT);
      const tokens = hub.peekAsset(ASSET_ID)?.asset.tokens ?? [];
      expect(tokens).toHaveLength(MINT_COUNT);
      expect(tokens.filter((token) => token.safety?.canTrade === true)).toHaveLength(MINT_COUNT);
      expect(rpc.stats.requests).toBe(requests);
      sub.unsubscribe();
      safetyHub.close();
    },
  );
});
