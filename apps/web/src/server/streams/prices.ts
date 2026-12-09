import type {
  CoinGeckoClient,
  OnchainPriceStream,
  OnchainPriceStreamStatus,
} from '@reiy/coingecko';
import { UpstreamError } from '@reiy/core';

/** One price push to clients. */
export interface PriceTick {
  mint: string;
  priceUsd: number;
  change24hPct?: number;
  marketCapUsd?: number;
  volume24hUsd?: number;
  /** Milliseconds since the epoch. */
  ts: number;
}

export interface PriceStatus {
  /** `websocket`: CoinGecko stream. `fallback`: shared server-side REST refresh. */
  source: 'websocket' | 'fallback';
  connected: boolean;
}

export interface PriceListener {
  onPrice(tick: PriceTick): void;
  onStatus(status: PriceStatus): void;
}

export interface PriceSubscription {
  /** Last known price of each requested mint that has one. */
  snapshot: PriceTick[];
  status: PriceStatus;
  /** Idempotent. */
  unsubscribe(): void;
}

export interface PriceHub {
  subscribe(mints: readonly string[], listener: PriceListener): PriceSubscription;
  readonly status: PriceStatus;
  /** Stops the upstream connection and every timer. For tests and hot reloads. */
  close(): void;
}

export interface PriceHubOptions {
  coingecko: Pick<CoinGeckoClient, 'onchainTokenPrices'>;
  /** Builds the upstream WebSocket client; `null` when it cannot be used (demo key). */
  createStream: (() => OnchainPriceStream) | null;
  /** Milliseconds since the epoch. */
  now: () => number;
  /** Fallback refresh period. Default 15 000 ms. */
  refreshIntervalMs?: number;
  /** How long the WebSocket may be down before the fallback starts. Default 5 000 ms. */
  wsGraceMs?: number;
  /** After the stream is rejected (auth, plan), retry it this much later. Default 10 min. */
  wsRetryAfterRejectMs?: number;
  /** Batches the REST seed for newly requested mints. Default 25 ms. */
  seedDelayMs?: number;
  /** Server log sink. Messages never contain keys. */
  log?: (message: string) => void;
}

const DEFAULTS = {
  refreshIntervalMs: 15_000,
  wsGraceMs: 5_000,
  wsRetryAfterRejectMs: 10 * 60_000,
  seedDelayMs: 25,
};

function unref(timer: unknown): void {
  (timer as { unref?: () => void } | undefined)?.unref?.();
}

function sameTick(a: PriceTick, b: PriceTick, priceOnly: boolean): boolean {
  if (a.priceUsd !== b.priceUsd) return false;
  if (priceOnly) return true;
  return (
    a.change24hPct === b.change24hPct &&
    a.marketCapUsd === b.marketCapUsd &&
    a.volume24hUsd === b.volume24hUsd
  );
}

function describeError(error: unknown): string {
  // UpstreamError messages are already sanitized by the client; anything else stays generic.
  return error instanceof UpstreamError ? error.message : 'unexpected error';
}

/**
 * One upstream price feed per server process, shared by every SSE client. Mints are
 * reference-counted: the first client subscribes upstream, the last one unsubscribes. Without
 * a usable CoinGecko WebSocket, a single server-side REST refresher covers the union of
 * subscribed mints. Clients only ever receive pushes, and only when a price changes.
 */
export function createPriceHub(options: PriceHubOptions): PriceHub {
  const { coingecko, now } = options;
  const refreshIntervalMs = options.refreshIntervalMs ?? DEFAULTS.refreshIntervalMs;
  const wsGraceMs = options.wsGraceMs ?? DEFAULTS.wsGraceMs;
  const wsRetryAfterRejectMs = options.wsRetryAfterRejectMs ?? DEFAULTS.wsRetryAfterRejectMs;
  const seedDelayMs = options.seedDelayMs ?? DEFAULTS.seedDelayMs;
  const log = options.log ?? ((message: string) => console.warn(`[bff] price hub: ${message}`));

  const refCounts = new Map<string, number>();
  const listeners = new Map<PriceListener, ReadonlySet<string>>();
  const cache = new Map<string, PriceTick>();
  const pendingSeed = new Set<string>();

  let stream: OnchainPriceStream | null = null;
  let streamOff: (() => void)[] = [];
  let mode: PriceStatus['source'] = options.createStream ? 'websocket' : 'fallback';
  let wsConnected = false;
  let fallbackConnected = false;
  let refreshing = false;
  let closed = false;
  let graceTimer: ReturnType<typeof setTimeout> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let seedTimer: ReturnType<typeof setTimeout> | undefined;
  let refreshTimer: ReturnType<typeof setInterval> | undefined;
  let lastStatus = currentStatus();

  function currentStatus(): PriceStatus {
    return mode === 'websocket'
      ? { source: 'websocket', connected: wsConnected }
      : { source: 'fallback', connected: fallbackConnected };
  }

  function emitStatus(): void {
    const status = currentStatus();
    if (status.source === lastStatus.source && status.connected === lastStatus.connected) return;
    lastStatus = status;
    for (const listener of listeners.keys()) {
      try {
        listener.onStatus(status);
      } catch (error) {
        log(`status listener failed: ${describeError(error)}`);
      }
    }
  }

  function publish(tick: PriceTick, priceOnly: boolean): void {
    if (!refCounts.has(tick.mint)) return;
    const previous = cache.get(tick.mint);
    if (previous && sameTick(previous, tick, priceOnly)) return;
    cache.set(tick.mint, tick);
    for (const [listener, mints] of listeners) {
      if (!mints.has(tick.mint)) continue;
      try {
        listener.onPrice(tick);
      } catch (error) {
        log(`price listener failed: ${describeError(error)}`);
      }
    }
  }

  async function fetchPrices(mints: readonly string[], updatesStatus: boolean): Promise<void> {
    if (mints.length === 0) return;
    try {
      const { token_prices: prices } = await coingecko.onchainTokenPrices(mints);
      const ts = now();
      for (const mint of mints) {
        const raw = prices[mint];
        const priceUsd = raw === null || raw === undefined ? NaN : Number(raw);
        if (Number.isFinite(priceUsd)) publish({ mint, priceUsd, ts }, true);
      }
      if (updatesStatus) fallbackConnected = true;
    } catch (error) {
      log(`REST price refresh failed: ${describeError(error)}`);
      if (updatesStatus) fallbackConnected = false;
    }
    if (updatesStatus && !closed) emitStatus();
  }

  async function refresh(): Promise<void> {
    if (refreshing || closed) return;
    refreshing = true;
    try {
      await fetchPrices([...refCounts.keys()], true);
    } finally {
      refreshing = false;
    }
  }

  /** The refresher runs only in fallback mode and only while someone listens. */
  function syncRefresher(): void {
    const shouldRun = !closed && mode === 'fallback' && refCounts.size > 0;
    if (shouldRun && refreshTimer === undefined) {
      refreshTimer = setInterval(() => void refresh(), refreshIntervalMs);
      unref(refreshTimer);
      void refresh();
    } else if (!shouldRun && refreshTimer !== undefined) {
      clearInterval(refreshTimer);
      refreshTimer = undefined;
    }
  }

  function enterFallback(): void {
    if (graceTimer !== undefined) clearTimeout(graceTimer);
    graceTimer = undefined;
    if (mode !== 'fallback') {
      mode = 'fallback';
      log('CoinGecko stream unavailable, using the server-side REST refresh');
    }
    emitStatus();
    syncRefresher();
  }

  function armGrace(): void {
    if (graceTimer !== undefined || mode !== 'websocket' || wsConnected) return;
    graceTimer = setTimeout(() => {
      graceTimer = undefined;
      if (!wsConnected) enterFallback();
    }, wsGraceMs);
    unref(graceTimer);
  }

  function dropStream(): void {
    for (const off of streamOff) off();
    streamOff = [];
    stream?.close();
    stream = null;
    wsConnected = false;
  }

  function onStreamStatus(status: OnchainPriceStreamStatus): void {
    switch (status.state) {
      case 'subscribed':
        wsConnected = true;
        if (graceTimer !== undefined) clearTimeout(graceTimer);
        graceTimer = undefined;
        mode = 'websocket';
        syncRefresher();
        emitStatus();
        return;
      case 'rejected':
        log(`CoinGecko stream stopped: ${status.reason ?? 'rejected'}`);
        dropStream();
        enterFallback();
        if (!closed && retryTimer === undefined) {
          retryTimer = setTimeout(() => {
            retryTimer = undefined;
            if (refCounts.size > 0) ensureStream();
          }, wsRetryAfterRejectMs);
          unref(retryTimer);
        }
        return;
      case 'closed':
        return;
      default:
        wsConnected = false;
        emitStatus();
        armGrace();
    }
  }

  function ensureStream(): void {
    if (stream || closed || !options.createStream || retryTimer !== undefined) return;
    try {
      stream = options.createStream();
    } catch (error) {
      log(`cannot create the CoinGecko stream: ${error instanceof Error ? error.name : 'error'}`);
      stream = null;
      enterFallback();
      return;
    }
    const current = stream;
    streamOff = [
      current.onStatus(onStreamStatus),
      current.onPrice((update) => {
        const tick: PriceTick = {
          mint: update.tokenAddress,
          priceUsd: update.priceUsd,
          ts: update.ts,
          ...(update.change24hPct !== undefined && { change24hPct: update.change24hPct }),
          ...(update.marketCapUsd !== undefined && { marketCapUsd: update.marketCapUsd }),
          ...(update.volume24hUsd !== undefined && { volume24hUsd: update.volume24hUsd }),
        };
        publish(tick, false);
      }),
    ];
    if (refCounts.size > 0) current.subscribe([...refCounts.keys()]);
    if (!wsConnected) armGrace();
  }

  function scheduleSeed(mints: readonly string[]): void {
    for (const mint of mints) pendingSeed.add(mint);
    if (pendingSeed.size === 0 || seedTimer !== undefined) return;
    seedTimer = setTimeout(() => {
      seedTimer = undefined;
      const batch = [...pendingSeed].filter((mint) => refCounts.has(mint) && !cache.has(mint));
      pendingSeed.clear();
      void fetchPrices(batch, false);
    }, seedDelayMs);
    unref(seedTimer);
  }

  return {
    subscribe(requested, listener) {
      const mints = new Set(requested);
      const added: string[] = [];
      for (const mint of mints) {
        const count = refCounts.get(mint) ?? 0;
        refCounts.set(mint, count + 1);
        if (count === 0) added.push(mint);
      }

      if (!closed && added.length > 0) {
        if (stream) stream.subscribe(added);
        else ensureStream();
        armGrace();
        syncRefresher();
      }
      // A one-shot REST read gives new mints a price now instead of at the next stream update
      // or refresh tick. The REST client caches it, so overlapping reads stay cheap.
      if (!closed) scheduleSeed([...mints].filter((mint) => !cache.has(mint)));
      // One wrapper per subscription, so the same listener subscribed twice counts twice.
      // Registered last so the new client hears nothing before its snapshot.
      const own: PriceListener = {
        onPrice: (tick) => listener.onPrice(tick),
        onStatus: (status) => listener.onStatus(status),
      };
      listeners.set(own, mints);

      const snapshot: PriceTick[] = [];
      for (const mint of mints) {
        const tick = cache.get(mint);
        if (tick) snapshot.push(tick);
      }

      let active = true;
      return {
        snapshot,
        status: currentStatus(),
        unsubscribe() {
          if (!active) return;
          active = false;
          listeners.delete(own);
          const removed: string[] = [];
          for (const mint of mints) {
            const count = (refCounts.get(mint) ?? 1) - 1;
            if (count > 0) {
              refCounts.set(mint, count);
            } else {
              refCounts.delete(mint);
              cache.delete(mint);
              pendingSeed.delete(mint);
              removed.push(mint);
            }
          }
          if (removed.length > 0) stream?.unsubscribe(removed);
          syncRefresher();
        },
      };
    },

    get status() {
      return currentStatus();
    },

    close() {
      closed = true;
      for (const timer of [graceTimer, retryTimer, seedTimer]) {
        if (timer !== undefined) clearTimeout(timer);
      }
      graceTimer = retryTimer = seedTimer = undefined;
      if (refreshTimer !== undefined) clearInterval(refreshTimer);
      refreshTimer = undefined;
      dropStream();
      listeners.clear();
    },
  };
}
