import type {
  OnchainPriceStream,
  OnchainPriceStreamStatus,
  OnchainPriceUpdate,
  OnchainTokenPrices,
} from '@reiy/coingecko';
import { UpstreamError } from '@reiy/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPriceHub } from '@/server/streams/prices';
import type {
  PriceHubOptions,
  PriceListener,
  PriceStatus,
  PriceTick,
} from '@/server/streams/prices';

const MINT_A = 'So11111111111111111111111111111111111111112';
const MINT_B = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const NOW = 1_700_000_000_000;

class FakeStream implements OnchainPriceStream {
  subscribed: string[][] = [];
  unsubscribed: string[][] = [];
  closed = false;
  status: OnchainPriceStreamStatus = { state: 'idle', attempt: 0 };
  private priceListeners = new Set<(update: OnchainPriceUpdate) => void>();
  private statusListeners = new Set<(status: OnchainPriceStreamStatus) => void>();

  get subscriptions(): string[] {
    return [];
  }

  subscribe(addresses: readonly string[]): void {
    this.subscribed.push([...addresses]);
  }

  unsubscribe(addresses: readonly string[]): void {
    this.unsubscribed.push([...addresses]);
  }

  onPrice(listener: (update: OnchainPriceUpdate) => void): () => void {
    this.priceListeners.add(listener);
    return () => this.priceListeners.delete(listener);
  }

  onStatus(listener: (status: OnchainPriceStreamStatus) => void): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  close(): void {
    this.closed = true;
  }

  emitStatus(state: OnchainPriceStreamStatus['state'], reason?: string): void {
    this.status = { state, attempt: 0, ...(reason !== undefined && { reason }) };
    for (const listener of this.statusListeners) listener(this.status);
  }

  emitPrice(tokenAddress: string, priceUsd: number, extra: Partial<OnchainPriceUpdate> = {}) {
    const update: OnchainPriceUpdate = {
      network: 'solana',
      tokenAddress,
      priceUsd,
      ts: NOW,
      ...extra,
    };
    for (const listener of this.priceListeners) listener(update);
  }
}

function recorder() {
  const prices: PriceTick[] = [];
  const statuses: PriceStatus[] = [];
  const listener: PriceListener = {
    onPrice: (tick) => prices.push(tick),
    onStatus: (status) => statuses.push(status),
  };
  return { listener, prices, statuses };
}

function restPrices(prices: Record<string, string | null>): OnchainTokenPrices {
  return { token_prices: prices, total_reserve_in_usd: {} };
}

function setup(overrides: Partial<PriceHubOptions> & { websocket?: boolean } = {}) {
  const streams: FakeStream[] = [];
  const onchainTokenPrices = vi.fn<(mints: readonly string[]) => Promise<OnchainTokenPrices>>(
    async () => restPrices({}),
  );
  const log = vi.fn<(message: string) => void>();
  const hub = createPriceHub({
    coingecko: { onchainTokenPrices },
    createStream:
      overrides.websocket === false
        ? null
        : () => {
            const stream = new FakeStream();
            streams.push(stream);
            return stream;
          },
    now: () => NOW,
    log,
    ...overrides,
  });
  const stream = () => {
    const latest = streams.at(-1);
    if (!latest) throw new Error('no stream');
    return latest;
  };
  return { hub, streams, stream, onchainTokenPrices, log };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('createPriceHub (websocket)', () => {
  it('opens one upstream stream and ref-counts mints across clients', async () => {
    const { hub, streams, stream } = setup();
    const a = hub.subscribe([MINT_A, MINT_A], recorder().listener);
    const b = hub.subscribe([MINT_A, MINT_B], recorder().listener);

    expect(streams).toHaveLength(1);
    expect(stream().subscribed).toEqual([[MINT_A], [MINT_B]]);

    a.unsubscribe();
    a.unsubscribe();
    expect(stream().unsubscribed).toEqual([]);
    b.unsubscribe();
    expect(stream().unsubscribed).toEqual([[MINT_A, MINT_B]]);
    hub.close();
  });

  it('counts the same listener subscribed twice as two clients', () => {
    const { hub, stream } = setup();
    const client = recorder();
    const first = hub.subscribe([MINT_A], client.listener);
    hub.subscribe([MINT_A], client.listener);
    first.unsubscribe();
    expect(stream().unsubscribed).toEqual([]);
    stream().emitPrice(MINT_A, 4);
    expect(client.prices).toHaveLength(1);
    hub.close();
  });

  it('pushes only changed prices to clients of that mint and serves a cached snapshot', () => {
    const { hub, stream } = setup();
    const first = recorder();
    const other = recorder();
    hub.subscribe([MINT_A], first.listener);
    hub.subscribe([MINT_B], other.listener);
    stream().emitStatus('subscribed');

    stream().emitPrice(MINT_A, 10, { change24hPct: 1.5 });
    stream().emitPrice(MINT_A, 10, { change24hPct: 1.5, ts: NOW + 1 });
    stream().emitPrice(MINT_A, 11);
    stream().emitPrice('UnknownMint1111111111111111111111111111111', 5);

    expect(first.prices).toEqual([
      { mint: MINT_A, priceUsd: 10, change24hPct: 1.5, ts: NOW },
      { mint: MINT_A, priceUsd: 11, ts: NOW },
    ]);
    expect(other.prices).toEqual([]);

    const late = hub.subscribe([MINT_A, MINT_B], recorder().listener);
    expect(late.snapshot).toEqual([{ mint: MINT_A, priceUsd: 11, ts: NOW }]);
    expect(late.status).toEqual({ source: 'websocket', connected: true });
    hub.close();
  });

  it('seeds new mints once over REST so clients get a price before the first stream update', async () => {
    const { hub, stream, onchainTokenPrices } = setup();
    const client = recorder();
    hub.subscribe([MINT_A, MINT_B], client.listener);
    stream().emitStatus('subscribed');
    onchainTokenPrices.mockResolvedValueOnce(restPrices({ [MINT_A]: '2.5', [MINT_B]: null }));

    await vi.advanceTimersByTimeAsync(25);
    expect(onchainTokenPrices).toHaveBeenCalledTimes(1);
    expect(onchainTokenPrices.mock.calls[0]?.[0]).toEqual([MINT_A, MINT_B]);
    expect(client.prices).toEqual([{ mint: MINT_A, priceUsd: 2.5, ts: NOW }]);

    // Connected stream: no periodic REST refresh.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(onchainTokenPrices).toHaveBeenCalledTimes(1);
    hub.close();
  });

  it('does not notify a client before it has its snapshot', () => {
    const { hub } = setup({
      createStream: () => {
        const stream = new FakeStream();
        // Emits synchronously while the hub subscribes.
        stream.subscribe = () => stream.emitStatus('connecting');
        return stream;
      },
    });
    const client = recorder();
    hub.subscribe([MINT_A], client.listener);
    expect(client.statuses).toEqual([]);
    hub.close();
  });
});

describe('createPriceHub (fallback)', () => {
  it('uses one shared REST refresher for the union of mints when there is no stream', async () => {
    const { hub, onchainTokenPrices } = setup({ websocket: false });
    const a = recorder();
    const b = recorder();
    onchainTokenPrices.mockResolvedValue(restPrices({ [MINT_A]: '1', [MINT_B]: '2' }));

    const subA = hub.subscribe([MINT_A], a.listener);
    expect(subA.status).toEqual({ source: 'fallback', connected: false });
    hub.subscribe([MINT_A, MINT_B], b.listener);
    await vi.advanceTimersByTimeAsync(25);
    expect(a.prices).toEqual([{ mint: MINT_A, priceUsd: 1, ts: NOW }]);
    expect(b.prices).toEqual([
      { mint: MINT_A, priceUsd: 1, ts: NOW },
      { mint: MINT_B, priceUsd: 2, ts: NOW },
    ]);
    expect(a.statuses).toEqual([{ source: 'fallback', connected: true }]);

    // Unchanged prices are not pushed again.
    onchainTokenPrices.mockClear();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(onchainTokenPrices).toHaveBeenCalledTimes(1);
    expect(onchainTokenPrices.mock.calls[0]?.[0]).toEqual([MINT_A, MINT_B]);
    expect(b.prices).toHaveLength(2);

    onchainTokenPrices.mockResolvedValue(restPrices({ [MINT_A]: '1', [MINT_B]: '2.25' }));
    await vi.advanceTimersByTimeAsync(15_000);
    expect(b.prices.at(-1)).toEqual({ mint: MINT_B, priceUsd: 2.25, ts: NOW });
    expect(a.prices).toHaveLength(1);
    hub.close();
  });

  it('stops refreshing when the last client leaves', async () => {
    const { hub, onchainTokenPrices } = setup({ websocket: false });
    const sub = hub.subscribe([MINT_A], recorder().listener);
    await vi.advanceTimersByTimeAsync(25);
    sub.unsubscribe();
    onchainTokenPrices.mockClear();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(onchainTokenPrices).not.toHaveBeenCalled();
    hub.close();
  });

  it('reports a failed refresh as disconnected and logs no secrets', async () => {
    const { hub, onchainTokenPrices, log } = setup({ websocket: false });
    onchainTokenPrices.mockRejectedValue(
      new UpstreamError('coingecko', 500, 'GET /onchain failed with HTTP 500'),
    );
    const client = recorder();
    hub.subscribe([MINT_A], client.listener);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(hub.status).toEqual({ source: 'fallback', connected: false });
    expect(log).toHaveBeenCalledWith(expect.stringContaining('HTTP 500'));
    hub.close();
  });

  it('switches to the fallback when the stream stays down, and back when it recovers', async () => {
    const { hub, stream, onchainTokenPrices } = setup({ wsGraceMs: 5_000 });
    const client = recorder();
    hub.subscribe([MINT_A], client.listener);
    stream().emitStatus('connecting');
    onchainTokenPrices.mockResolvedValue(restPrices({ [MINT_A]: '3' }));

    await vi.advanceTimersByTimeAsync(4_999);
    expect(hub.status.source).toBe('websocket');
    await vi.advanceTimersByTimeAsync(1);
    expect(hub.status).toEqual({ source: 'fallback', connected: true });
    expect(client.statuses).toContainEqual({ source: 'fallback', connected: true });

    stream().emitStatus('subscribed');
    expect(hub.status).toEqual({ source: 'websocket', connected: true });
    onchainTokenPrices.mockClear();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(onchainTokenPrices).not.toHaveBeenCalled();

    // A fallback price equal to the stream price is not pushed again.
    expect(client.prices).toEqual([{ mint: MINT_A, priceUsd: 3, ts: NOW }]);
    hub.close();
  });

  it('drops a rejected stream, falls back at once and retries the stream later', async () => {
    const { hub, streams, stream, log } = setup({ wsRetryAfterRejectMs: 600_000 });
    hub.subscribe([MINT_A], recorder().listener);
    const rejected = stream();
    rejected.emitStatus('rejected', 'subscription rejected (check the API plan)');

    expect(rejected.closed).toBe(true);
    expect(hub.status.source).toBe('fallback');
    expect(log).toHaveBeenCalledWith(expect.stringContaining('subscription rejected'));

    await vi.advanceTimersByTimeAsync(600_000);
    expect(streams).toHaveLength(2);
    expect(stream().subscribed).toEqual([[MINT_A]]);
    stream().emitStatus('subscribed');
    expect(hub.status).toEqual({ source: 'websocket', connected: true });
    hub.close();
  });
});
