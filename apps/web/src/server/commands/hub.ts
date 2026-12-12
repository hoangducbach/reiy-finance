import type { CoinGeckoClient } from '@reiy/coingecko';
import {
  EMPTY_COMMAND_FEED_STATE,
  MIN_DISPLAY_MS,
  MIN_RESERVE_USD,
  UpstreamError,
  evaluateCommandFeed,
} from '@reiy/core';
import type {
  BuyThresholds,
  AssetSnapshot,
  Command,
  CommandFeedState,
  CommandRemoval,
  HoldingSnapshot,
  MarketSessionState,
  ReferenceClose,
  ReferencePriceAdapter,
  TokenSafetyReport,
} from '@reiy/core';
import { classifyMarketSession } from '@reiy/reference-price';
import type { MintSafetyResult } from '@reiy/solana';
import { createLimiter } from '@/server/limit';
import type { PriceHub, PriceSubscription, PriceTick } from '@/server/streams/prices';
import type { SafetyHub, SafetySubscription } from '@/server/streams/safety';
import { DEMO_ASSET_ID, demoAssetSnapshot } from './demo';
import type { HistoryRequest, PremiumHistoryLoader } from './history';
import type { DemoAssetSettings } from './demo';
import { loadWalletPositions, toHoldings } from './holdings';
import type { WalletPosition } from './holdings';
import { loadReference, parseUsd, toAssetSnapshot } from './snapshot';
import { loadWatchlist } from './watchlist';
import type { WatchlistAsset } from './watchlist';

/** Timings and caps of the command hub. */
export interface CommandHubSettings {
  /**
   * Watchlist, prices with DEX reserves, and reference closes are refreshed together this often
   * (spec §8.2: the screener cache, 60 s). Each tick also re-evaluates the market session.
   */
  refreshMs: number;
  /** Tokens without a live safety subscription are re-inspected this often. */
  safetyPollMs: number;
  /** Wallet balances and PnL of a personal overlay are re-read this often. */
  walletRefreshMs: number;
  /** Input changes within this window cause one recompute. */
  debounceMs: number;
  /** A new subscriber waits at most this long for the first evaluation before its snapshot. */
  readyTimeoutMs: number;
  /**
   * Most Solana `accountSubscribe` subscriptions the hub holds. Display-eligible tokens (reserve
   * at least MIN_RESERVE_USD) take them, deepest reserve first; every other token is polled.
   */
  maxLiveSafety: number;
  /**
   * A token whose premium history failed to load is retried after this long. A loaded history
   * is kept for the rest of its UTC day (spec §8.6: daily, not per tick).
   */
  historyRetryMs: number;
  /** Most wallets with a personal overlay; further wallets get the shared feed. */
  maxWalletOverlays: number;
  /**
   * A watchlist read (`readWatchlist`) keeps the hub running this long without stream
   * subscribers, so repeated reads share one warm hub instead of reloading every upstream.
   */
  watchlistLeaseMs: number;
}

export const COMMAND_HUB_DEFAULTS: Readonly<CommandHubSettings> = Object.freeze({
  refreshMs: 60_000,
  safetyPollMs: 5 * 60_000,
  walletRefreshMs: 60_000,
  debounceMs: 250,
  readyTimeoutMs: 5_000,
  maxLiveSafety: 40,
  // Matches the Marketstack transient-failure block, so a timeout costs 15 minutes, not an hour.
  historyRetryMs: 15 * 60_000,
  maxWalletOverlays: 200,
  watchlistLeaseMs: 60_000,
});

/**
 * Live safety subscriptions requested at once. The safety hub bounds its own RPC load (the poll
 * transport shares one batched read, the subscribe transport opens a few mints at a time), so
 * this only caps pending requests. A small value would split the shared first read into many.
 */
export const SAFETY_SUBSCRIBE_CONCURRENCY = 50;

export interface CommandListener {
  onUpsert(command: Command): void;
  onRemove(removal: CommandRemoval): void;
}

export interface CommandSubscription {
  /** The ranked feed when the subscription started. */
  snapshot: Command[];
  /** Idempotent. */
  unsubscribe(): void;
}

export interface CommandAssetView {
  asset: AssetSnapshot;
  session: MarketSessionState;
}

/** The hub's whole watchlist as last evaluated (the devnet demo asset is not part of it). */
export interface CommandWatchlistView {
  assets: AssetSnapshot[];
  session: MarketSessionState;
  /** Epoch milliseconds of the hub's last evaluation of its inputs. */
  updatedAtMs: number;
}

export interface CommandHubStats {
  running: boolean;
  listeners: number;
  overlays: number;
  liveSafety: number;
  watchlist: number;
}

export interface CommandHub {
  /**
   * Resolves with the current feed once the first evaluation is done (or after
   * `readyTimeoutMs`). With a wallet the listener gets that wallet's personal feed.
   */
  subscribe(
    listener: CommandListener,
    options?: { wallet?: string | null },
  ): Promise<CommandSubscription>;
  /** The hub's current snapshot of one watchlist asset; `null` when cold or not watched. */
  peekAsset(assetId: string): CommandAssetView | null;
  /**
   * The current watchlist with prices, reserves, NYSE closes and safety, from memory. A cold hub
   * is started and kept running for `watchlistLeaseMs` after the last read; the read waits at
   * most `readyTimeoutMs` for the first evaluation and resolves `null` if it is not done by then.
   */
  readWatchlist(): Promise<CommandWatchlistView | null>;
  readonly stats: CommandHubStats;
  /** Stops everything for good. For tests and hot reloads. */
  close(): void;
}

export interface CommandHubOptions {
  coingecko: Pick<
    CoinGeckoClient,
    'rwaMarkets' | 'rwaDetail' | 'onchainTokenPrices' | 'walletBalances' | 'walletPnl'
  >;
  referencePrice: ReferencePriceAdapter;
  priceHub: Pick<PriceHub, 'subscribe'>;
  safetyHub: Pick<SafetyHub, 'subscribe'>;
  /**
   * Batched one-shot Token2022SafetyGuard read (`inspectRwaMintSafetyMany`), for tokens without a
   * live subscription: one call per refresh for every token that is due.
   */
  inspectSafetyMany: (mints: readonly string[]) => Promise<ReadonlyMap<string, MintSafetyResult>>;
  /** Milliseconds since the epoch. */
  now: () => number;
  /**
   * Daily premium history per token (spec §8.6), for the confidence of buy commands. Loaded
   * once per UTC day for tokens with a reserve of at least MIN_RESERVE_USD; without it buy
   * commands carry `confidence: null`.
   */
  premiumHistory?: PremiumHistoryLoader;
  /**
   * Hackathon devnet demo (DEMO_ASSET_MINT): one fixed asset added to every evaluation and ranked
   * first. Its safety comes live from `safetyHub`, a safety hub on a devnet Connection, so
   * pausing the mint turns its buy command into a safety alert. Never priced through CoinGecko.
   */
  demo?: { settings: DemoAssetSettings; safetyHub: Pick<SafetyHub, 'subscribe'> };
  settings?: Partial<CommandHubSettings>;
  log?: (message: string) => void;
  /** Buy entry and exit thresholds (BUY_ENTER_DISCOUNT_PCT); the spec's defaults when absent. */
  buyThresholds?: BuyThresholds;
}

interface Registration {
  listener: CommandListener;
  /** False until the subscriber has its snapshot: earlier changes are already in it. */
  live: boolean;
}

interface Feed {
  state: CommandFeedState;
  commands: Command[];
  listeners: Set<Registration>;
}

interface Overlay extends Feed {
  wallet: string;
  positions: WalletPosition[];
  ready: Promise<void>;
  timer?: ReturnType<typeof setInterval>;
}

interface LiveSafety {
  subscription: SafetySubscription | null;
}

function unref(timer: unknown): void {
  (timer as { unref?: () => void } | undefined)?.unref?.();
}

function describeError(error: unknown): string {
  // UpstreamError messages are already sanitized by the clients; anything else stays generic.
  return error instanceof UpstreamError ? error.message : 'unexpected error';
}

function newFeed(): Feed {
  return { state: EMPTY_COMMAND_FEED_STATE, commands: [], listeners: new Set() };
}

function setOrDelete(map: Map<string, number>, key: string, value: number | null): void {
  if (value === null) map.delete(key);
  else map.set(key, value);
}

/**
 * The Command Feed engine (spec §8): one per server process, shared by every SSE client. Started
 * by the first subscriber (or watchlist read) and stopped when the last one leaves and no
 * watchlist lease holds it.
 *
 * Inputs: the watchlist and the CoinGecko REST prices, DEX reserves and reference closes
 * (refreshed every `refreshMs`), live prices from the price hub, and safety reports (live from
 * the safety hub for up to `maxLiveSafety` display-eligible tokens, polled in one batched read for
 * the rest). Any
 * change schedules one debounced `evaluateCommandFeed`, whose upserts and removals are pushed
 * to the subscribers. A wallet subscriber gets a personal overlay: the same evaluation with the
 * wallet's holdings and its own feed state, so take-profit commands and held-token safety
 * ranking apply to it alone.
 *
 * In demo mode the devnet demo asset joins every evaluation with fixed price, reserve and
 * reference and a live devnet safety report, and its commands rank first (`featuredAssetIds`).
 */
export function createCommandHub(options: CommandHubOptions): CommandHub {
  const { coingecko, referencePrice, priceHub, safetyHub, inspectSafetyMany, now, demo } = options;
  const cfg: CommandHubSettings = { ...COMMAND_HUB_DEFAULTS, ...options.settings };
  const log = options.log ?? ((message: string) => console.warn(`[bff] command hub: ${message}`));

  const shared = newFeed();
  const limitSubscribe = createLimiter(SAFETY_SUBSCRIBE_CONCURRENCY);
  const overlays = new Map<string, Overlay>();

  let closed = false;
  let running = false;
  /** Bumped on every start and stop, so late async results of an older run are dropped. */
  let generation = 0;
  let refreshingGeneration = -1;
  let ready: Promise<void> = Promise.resolve();
  let loaded = false;
  let refreshTimer: ReturnType<typeof setInterval> | undefined;
  let debounceTimer: ReturnType<typeof setTimeout> | undefined;
  let expiryTimer: ReturnType<typeof setTimeout> | undefined;
  /** Set while a watchlist read holds the hub running without stream subscribers. */
  let leaseTimer: ReturnType<typeof setTimeout> | undefined;
  let evaluatedAtMs = 0;

  let watchlist: WatchlistAsset[] = [];
  let assetOfMint = new Map<string, string>();
  const livePrices = new Map<string, number>();
  const restPrices = new Map<string, number>();
  const reserves = new Map<string, number>();
  const references = new Map<string, ReferenceClose | null>();
  const safety = new Map<string, TokenSafetyReport>();
  /** Daily premium history per mint, the UTC day it was loaded and the last attempt. */
  const histories = new Map<string, number[]>();
  const historyDay = new Map<string, string>();
  const historyAttemptAt = new Map<string, number>();
  const liveSafety = new Map<string, LiveSafety>();
  const polledAt = new Map<string, number>();
  let priceSubscription: PriceSubscription | null = null;
  let priceMintsKey = '';
  /** Live devnet safety of the demo mint; `null` until read, which keeps it out of the feed. */
  let demoSafety: TokenSafetyReport | null = null;
  let demoLive: LiveSafety | null = null;
  const featuredAssetIds: readonly string[] = demo ? [DEMO_ASSET_ID] : [];

  const isCurrent = (g: number): boolean => running && g === generation;
  const priceOf = (mint: string): number | null =>
    livePrices.get(mint) ?? restPrices.get(mint) ?? null;

  function buildAsset(asset: WatchlistAsset): AssetSnapshot {
    return toAssetSnapshot(asset, references.get(asset.assetId) ?? null, {
      priceUsd: priceOf,
      reserveUsd: (mint) => reserves.get(mint) ?? null,
      safety: (mint) => safety.get(mint) ?? null,
      premiumHistoryPct: (mint) => histories.get(mint) ?? null,
    });
  }

  function holdingsOf(overlay: Overlay): HoldingSnapshot[] {
    return toHoldings(overlay.positions, (mint) => assetOfMint.get(mint) ?? null, priceOf);
  }

  function notify(feed: Feed, removals: CommandRemoval[], upserts: Command[]): void {
    for (const registration of feed.listeners) {
      if (!registration.live) continue;
      try {
        for (const removal of removals) registration.listener.onRemove(removal);
        for (const command of upserts) registration.listener.onUpsert(command);
      } catch {
        log('a command listener failed');
      }
    }
  }

  function evaluateFeed(
    feed: Feed,
    assets: AssetSnapshot[],
    session: MarketSessionState,
    nowMs: number,
    holdings: HoldingSnapshot[],
  ): void {
    const result = evaluateCommandFeed({
      assets,
      session,
      holdings,
      now: nowMs,
      previous: feed.state,
      featuredAssetIds,
      ...(options.buyThresholds && { buyThresholds: options.buyThresholds }),
    });
    feed.state = result.state;
    feed.commands = result.commands;
    notify(feed, result.removals, result.upserts);
  }

  /** Re-evaluates once the earliest minimum display time ends, so held commands leave on time. */
  function scheduleExpiry(nowMs: number): void {
    if (expiryTimer !== undefined) clearTimeout(expiryTimer);
    expiryTimer = undefined;
    let earliest = Infinity;
    for (const feed of [shared, ...overlays.values()]) {
      for (const entry of feed.state.entries) {
        const end = entry.shownSinceMs + MIN_DISPLAY_MS;
        if (end > nowMs && end < earliest) earliest = end;
      }
    }
    if (!Number.isFinite(earliest)) return;
    expiryTimer = setTimeout(
      () => {
        expiryTimer = undefined;
        evaluate();
      },
      earliest - nowMs + 1,
    );
    unref(expiryTimer);
  }

  function evaluate(): void {
    if (!running || !loaded) return;
    const nowMs = now();
    evaluatedAtMs = nowMs;
    const session = classifyMarketSession(new Date(nowMs));
    const assets = watchlist.map(buildAsset);
    if (demo) assets.unshift(demoAssetSnapshot(demo.settings, demoSafety, nowMs));
    evaluateFeed(shared, assets, session, nowMs, []);
    for (const overlay of overlays.values()) {
      evaluateFeed(overlay, assets, session, nowMs, holdingsOf(overlay));
    }
    scheduleExpiry(nowMs);
  }

  function scheduleEvaluate(): void {
    if (!running || debounceTimer !== undefined) return;
    debounceTimer = setTimeout(() => {
      debounceTimer = undefined;
      evaluate();
    }, cfg.debounceMs);
    unref(debounceTimer);
  }

  function setSafety(mint: string, report: TokenSafetyReport): void {
    const previous = safety.get(mint);
    if (previous && JSON.stringify(previous) === JSON.stringify(report)) return;
    safety.set(mint, report);
    scheduleEvaluate();
  }

  function onPrice(g: number, tick: PriceTick): void {
    if (!isCurrent(g) || !assetOfMint.has(tick.mint)) return;
    if (livePrices.get(tick.mint) === tick.priceUsd) return;
    livePrices.set(tick.mint, tick.priceUsd);
    scheduleEvaluate();
  }

  function setWatchlist(g: number, next: WatchlistAsset[]): void {
    watchlist = next;
    assetOfMint = new Map(next.flatMap((a) => a.tokens.map((t) => [t.mint, a.assetId] as const)));
    for (const map of [
      livePrices,
      restPrices,
      reserves,
      safety,
      polledAt,
      histories,
      historyDay,
      historyAttemptAt,
    ]) {
      for (const mint of map.keys()) if (!assetOfMint.has(mint)) map.delete(mint);
    }
    const assetIds = new Set(next.map((asset) => asset.assetId));
    for (const id of references.keys()) if (!assetIds.has(id)) references.delete(id);

    const mints = [...assetOfMint.keys()].sort();
    const key = mints.join(',');
    if (key === priceMintsKey) return;
    // Subscribe to the new set before leaving the old one, so shared mints keep their stream.
    const previous = priceSubscription;
    priceSubscription =
      mints.length > 0
        ? priceHub.subscribe(mints, { onPrice: (tick) => onPrice(g, tick), onStatus: () => {} })
        : null;
    priceMintsKey = key;
    for (const tick of priceSubscription?.snapshot ?? []) livePrices.set(tick.mint, tick.priceUsd);
    previous?.unsubscribe();
  }

  async function refreshMarket(g: number): Promise<void> {
    const mints = [...assetOfMint.keys()];
    if (mints.length === 0) return;
    try {
      const result = await coingecko.onchainTokenPrices(mints);
      if (!isCurrent(g)) return;
      for (const mint of mints) {
        const price = parseUsd(result.token_prices[mint]);
        const reserve = parseUsd(result.total_reserve_in_usd[mint]);
        setOrDelete(restPrices, mint, price !== null && price > 0 ? price : null);
        setOrDelete(reserves, mint, reserve !== null && reserve >= 0 ? reserve : null);
      }
    } catch (error) {
      log(`price and reserve refresh failed: ${describeError(error)}`);
    }
  }

  async function refreshReferences(g: number): Promise<void> {
    // The Marketstack adapter batches these concurrent calls into one request.
    const entries = await Promise.all(
      watchlist.map(
        async (asset) =>
          [asset.assetId, await loadReference(referencePrice, asset.ticker)] as const,
      ),
    );
    if (!isCurrent(g)) return;
    for (const [assetId, reference] of entries) references.set(assetId, reference);
  }

  async function subscribeSafety(g: number, mint: string): Promise<void> {
    const entry: LiveSafety = { subscription: null };
    liveSafety.set(mint, entry);
    const wanted = (): boolean => isCurrent(g) && liveSafety.get(mint) === entry;
    try {
      const subscription = await limitSubscribe(async () =>
        // Skipped when the token left the live set (or the hub stopped) while it waited.
        wanted()
          ? safetyHub.subscribe(mint, (report) => {
              if (wanted()) setSafety(mint, report);
            })
          : null,
      );
      if (subscription === null) return;
      if (!wanted()) {
        subscription.unsubscribe();
        return;
      }
      entry.subscription = subscription;
      setSafety(mint, subscription.snapshot);
    } catch (error) {
      if (liveSafety.get(mint) === entry) liveSafety.delete(mint);
      log(`safety subscription failed for ${mint}: ${describeError(error)}`);
    }
  }

  /** Subscribes the demo mint on devnet; a failure is retried at the next refresh. */
  async function syncDemoSafety(g: number): Promise<void> {
    if (!demo || demoLive !== null) return;
    const entry: LiveSafety = { subscription: null };
    demoLive = entry;
    const { mint } = demo.settings;
    const wanted = (): boolean => isCurrent(g) && demoLive === entry;
    const apply = (report: TokenSafetyReport): void => {
      if (JSON.stringify(demoSafety) === JSON.stringify(report)) return;
      demoSafety = report;
      scheduleEvaluate();
    };
    try {
      const subscription = await demo.safetyHub.subscribe(mint, (report) => {
        if (wanted()) apply(report);
      });
      if (!wanted()) {
        subscription.unsubscribe();
        return;
      }
      entry.subscription = subscription;
      apply(subscription.snapshot);
    } catch (error) {
      if (demoLive === entry) demoLive = null;
      log(`devnet demo safety subscription failed for ${mint}: ${describeError(error)}`);
    }
  }

  async function pollSafety(g: number, mints: string[]): Promise<void> {
    if (mints.length === 0) return;
    const polledAtMs = now();
    for (const mint of mints) polledAt.set(mint, polledAtMs);
    let results: ReadonlyMap<string, MintSafetyResult>;
    try {
      results = await inspectSafetyMany(mints);
    } catch (error) {
      log(`safety check failed for ${mints.length} tokens: ${describeError(error)}`);
      return;
    }
    if (!isCurrent(g)) return;
    for (const [mint, result] of results) {
      if (!result.ok) log(`safety check failed for ${mint}: ${describeError(result.error)}`);
      else if (assetOfMint.has(mint)) setSafety(mint, result.report);
    }
  }

  /** Live subscriptions for the deepest display-eligible tokens, polling for the rest. */
  async function syncSafety(g: number): Promise<void> {
    const nowMs = now();
    const mints = [...assetOfMint.keys()];
    const depth = (mint: string): number => reserves.get(mint) ?? 0;
    const live = new Set(
      mints
        .filter((mint) => depth(mint) >= MIN_RESERVE_USD)
        .sort((a, b) => depth(b) - depth(a) || (a < b ? -1 : 1))
        .slice(0, cfg.maxLiveSafety),
    );
    for (const [mint, entry] of liveSafety) {
      if (live.has(mint)) continue;
      entry.subscription?.unsubscribe();
      liveSafety.delete(mint);
      polledAt.delete(mint);
    }
    // Bounded RPC load: subscriptions open a few at a time, and every due poll shares one read.
    const tasks: Promise<void>[] = [];
    const due: string[] = [];
    for (const mint of mints) {
      if (live.has(mint)) {
        if (!liveSafety.has(mint)) tasks.push(subscribeSafety(g, mint));
      } else if (nowMs - (polledAt.get(mint) ?? -Infinity) >= cfg.safetyPollMs) {
        due.push(mint);
      }
    }
    tasks.push(pollSafety(g, due));
    await Promise.all(tasks);
  }

  /**
   * Loads the premium history of deep tokens not loaded today, at most once per
   * `historyRetryMs` after a failure. Steady state costs nothing: one load per token per UTC day.
   */
  async function syncHistory(g: number): Promise<void> {
    if (!options.premiumHistory) return;
    const nowMs = now();
    const day = new Date(nowMs).toISOString().slice(0, 10);
    const requests: HistoryRequest[] = [];
    for (const asset of watchlist) {
      for (const token of asset.tokens) {
        if ((reserves.get(token.mint) ?? 0) < MIN_RESERVE_USD) continue;
        if (historyDay.get(token.mint) === day) continue;
        if (nowMs - (historyAttemptAt.get(token.mint) ?? -Infinity) < cfg.historyRetryMs) continue;
        requests.push({ mint: token.mint, ticker: asset.ticker });
      }
    }
    if (requests.length === 0) return;
    for (const request of requests) historyAttemptAt.set(request.mint, nowMs);
    let loaded: Map<string, number[]>;
    try {
      loaded = await options.premiumHistory(requests);
    } catch (error) {
      log(`premium history failed: ${describeError(error)}`);
      return;
    }
    if (!isCurrent(g)) return;
    for (const [mint, premiums] of loaded) {
      if (!assetOfMint.has(mint)) continue;
      histories.set(mint, premiums);
      historyDay.set(mint, day);
    }
    scheduleEvaluate();
  }

  async function refresh(g: number): Promise<void> {
    if (refreshingGeneration === g) return;
    refreshingGeneration = g;
    // Devnet, independent of the mainnet inputs: read in parallel with them.
    const demoTask = syncDemoSafety(g);
    try {
      let next = watchlist;
      try {
        next = await loadWatchlist(coingecko, log);
      } catch (error) {
        log(`watchlist refresh failed, keeping the last one: ${describeError(error)}`);
      }
      if (!isCurrent(g)) return;
      setWatchlist(g, next);
      await Promise.all([refreshMarket(g), refreshReferences(g)]);
      if (!isCurrent(g)) return;
      await Promise.all([syncSafety(g), demoTask, syncHistory(g)]);
    } finally {
      if (refreshingGeneration === g) refreshingGeneration = -1;
    }
    scheduleEvaluate();
  }

  function start(): void {
    running = true;
    generation += 1;
    const g = generation;
    ready = refresh(g).then(() => {
      if (!isCurrent(g)) return;
      loaded = true;
      evaluate();
    });
    refreshTimer = setInterval(() => {
      scheduleEvaluate();
      void refresh(g);
    }, cfg.refreshMs);
    unref(refreshTimer);
  }

  function releaseOverlay(overlay: Overlay): void {
    if (overlay.timer !== undefined) clearInterval(overlay.timer);
    overlay.timer = undefined;
    if (overlays.get(overlay.wallet) === overlay) overlays.delete(overlay.wallet);
  }

  function stop(): void {
    running = false;
    loaded = false;
    generation += 1;
    for (const timer of [debounceTimer, expiryTimer, leaseTimer]) {
      if (timer !== undefined) clearTimeout(timer);
    }
    if (refreshTimer !== undefined) clearInterval(refreshTimer);
    debounceTimer = expiryTimer = refreshTimer = leaseTimer = undefined;
    evaluatedAtMs = 0;
    priceSubscription?.unsubscribe();
    priceSubscription = null;
    priceMintsKey = '';
    for (const entry of liveSafety.values()) entry.subscription?.unsubscribe();
    liveSafety.clear();
    demoLive?.subscription?.unsubscribe();
    demoLive = null;
    demoSafety = null;
    for (const map of [livePrices, restPrices, reserves, safety, polledAt]) map.clear();
    for (const map of [histories, historyDay, historyAttemptAt]) map.clear();
    references.clear();
    watchlist = [];
    assetOfMint = new Map();
    for (const overlay of [...overlays.values()]) releaseOverlay(overlay);
    shared.state = EMPTY_COMMAND_FEED_STATE;
    shared.commands = [];
  }

  async function refreshOverlay(g: number, overlay: Overlay): Promise<void> {
    try {
      const positions = await loadWalletPositions(coingecko, overlay.wallet);
      if (isCurrent(g) && overlays.get(overlay.wallet) === overlay) overlay.positions = positions;
    } catch (error) {
      log(`wallet refresh failed: ${describeError(error)}`);
    }
  }

  function acquireOverlay(wallet: string): Overlay | null {
    const existing = overlays.get(wallet);
    if (existing) return existing;
    if (overlays.size >= cfg.maxWalletOverlays) {
      log(`${cfg.maxWalletOverlays} wallet overlays in use; a wallet gets the shared feed`);
      return null;
    }
    const g = generation;
    const overlay: Overlay = { ...newFeed(), wallet, positions: [], ready: Promise.resolve() };
    overlays.set(wallet, overlay);
    overlay.ready = Promise.all([ready, refreshOverlay(g, overlay)]).then(() => evaluate());
    overlay.timer = setInterval(() => {
      void refreshOverlay(g, overlay).then(scheduleEvaluate);
    }, cfg.walletRefreshMs);
    unref(overlay.timer);
    return overlay;
  }

  function listenerCount(): number {
    let count = shared.listeners.size;
    for (const overlay of overlays.values()) count += overlay.listeners.size;
    return count;
  }

  /** Stops the hub once nothing holds it: no stream subscriber and no watchlist lease. */
  function stopIfIdle(): void {
    if (running && listenerCount() === 0 && leaseTimer === undefined) stop();
  }

  function lease(): void {
    if (!running) start();
    if (leaseTimer !== undefined) clearTimeout(leaseTimer);
    leaseTimer = setTimeout(() => {
      leaseTimer = undefined;
      stopIfIdle();
    }, cfg.watchlistLeaseMs);
    unref(leaseTimer);
  }

  async function waitAtMost(promise: Promise<void>, ms: number): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, ms);
      unref(timer);
    });
    try {
      await Promise.race([promise.catch(() => {}), timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    async subscribe(listener, subscribeOptions = {}) {
      if (closed) throw new Error('the command hub is closed');
      if (!running) start();
      const wallet = subscribeOptions.wallet ?? null;
      const overlay = wallet === null ? null : acquireOverlay(wallet);
      const feed: Feed = overlay ?? shared;
      // Registered now so the hub keeps running while the subscriber waits for its snapshot.
      const registration: Registration = { listener, live: false };
      feed.listeners.add(registration);

      let active = true;
      const unsubscribe = (): void => {
        if (!active) return;
        active = false;
        feed.listeners.delete(registration);
        if (overlay !== null && overlay.listeners.size === 0) releaseOverlay(overlay);
        stopIfIdle();
      };

      await waitAtMost(overlay?.ready ?? ready, cfg.readyTimeoutMs);
      if (!active) return { snapshot: [], unsubscribe };
      registration.live = true;
      return { snapshot: [...feed.commands], unsubscribe };
    },

    peekAsset(assetId) {
      if (!running || !loaded) return null;
      const asset = watchlist.find((candidate) => candidate.assetId === assetId);
      if (asset === undefined) return null;
      return { asset: buildAsset(asset), session: classifyMarketSession(new Date(now())) };
    },

    async readWatchlist() {
      if (closed) throw new Error('the command hub is closed');
      lease();
      if (!loaded) await waitAtMost(ready, cfg.readyTimeoutMs);
      if (!running || !loaded) return null;
      const nowMs = now();
      return {
        assets: watchlist.map(buildAsset),
        session: classifyMarketSession(new Date(nowMs)),
        updatedAtMs: evaluatedAtMs || nowMs,
      };
    },

    get stats() {
      return {
        running,
        listeners: listenerCount(),
        overlays: overlays.size,
        liveSafety: liveSafety.size,
        watchlist: watchlist.length,
      };
    },

    close() {
      closed = true;
      for (const feed of [shared, ...overlays.values()]) feed.listeners.clear();
      if (running) stop();
    },
  };
}
