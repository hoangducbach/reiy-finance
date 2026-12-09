import { MIN_DISPLAY_MS } from '@reiy/core';
import type { Command, CommandRemoval, ReferencePriceQuote, TokenSafetyReport } from '@reiy/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCommandHub } from './hub';
import type { CommandHubSettings, CommandListener } from './hub';
import {
  ASSET_ID,
  NVDAON,
  NVDAX,
  NVIDIA_TOKENS,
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
const BUY_TITLE = 'Buy NVIDIA 1.0% below the NYSE close of 2026-12-08, through NVDAx';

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
  const inspectSafety = vi.fn(async (mint: string) => safeReport(mint));
  const getQuote = vi.fn(options.quote ?? (async (symbol: string) => eodQuote(symbol, 100)));
  const log = vi.fn();
  const hub = createCommandHub({
    coingecko,
    referencePrice: { getQuote },
    priceHub: priceHub.hub,
    safetyHub: safetyHub.hub,
    inspectSafety,
    now: () => Date.now(),
    settings: options.settings,
    log,
  });
  return { hub, market, coingecko, priceHub, safetyHub, inspectSafety, getQuote, log };
}

beforeEach(() => {
  vi.useFakeTimers({ now: REGULAR_SESSION_MS });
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
      metrics: { priceUsd: 99, referenceCloseUsd: 100, reserveUsd: 1_000_000, session: 'REGULAR' },
    });
    expect(coingecko.onchainTokenPrices).toHaveBeenCalledWith([NVDAX, NVDAON]);
    expect(priceHub.subscribe).toHaveBeenCalledWith([NVDAON, NVDAX].sort(), expect.anything());
    expect(getQuote).toHaveBeenCalledWith('NVDA');
    expect(hub.peekAsset(ASSET_ID)).toMatchObject({
      session: 'REGULAR',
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
      title: 'Buy NVIDIA 1.3% below the NYSE close of 2026-12-08, through NVDAx',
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
    const { hub, safetyHub, inspectSafety } = setup({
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
    expect(inspectSafety.mock.calls.map(([mint]) => mint).sort()).toEqual([NVDAX, shallow].sort());
    expect(hub.stats.liveSafety).toBe(1);

    // Polls are not repeated on the 1-minute refresh, only after 5 minutes.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(inspectSafety).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(4 * 60_000);
    expect(inspectSafety).toHaveBeenCalledTimes(4);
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
