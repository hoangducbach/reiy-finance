import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { backoffDelay, createOnchainPriceStream } from './stream.js';
import type { OnchainPriceStreamOptions, OnchainPriceStreamStatus } from './stream.js';
import type { OnchainPriceUpdate } from './stream-protocol.js';

const API_KEY = 'secret-cg-stream-key';
const MINT_A = 'So11111111111111111111111111111111111111112';
const MINT_B = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const IDENTIFIER = JSON.stringify({ channel: 'OnchainSimpleTokenPrice' });

class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  readyState = 0;
  sent: string[] = [];
  closedWith: { code?: number; reason?: string } | undefined;
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;

  constructor(readonly url: string) {
    FakeWebSocket.instances.push(this);
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(code?: number, reason?: string): void {
    this.closedWith = { code, reason };
    this.readyState = 3;
  }

  // Server side helpers.
  open(): void {
    this.readyState = 1;
    this.onopen?.({});
  }

  receive(message: unknown): void {
    this.onmessage?.({ data: typeof message === 'string' ? message : JSON.stringify(message) });
  }

  confirm(): void {
    this.receive({ identifier: IDENTIFIER, type: 'confirm_subscription' });
  }

  drop(code = 1006, reason = ''): void {
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }

  sentJson(): unknown[] {
    return this.sent.map((text) => {
      const parsed = JSON.parse(text) as { data?: string };
      return parsed.data ? { ...parsed, data: JSON.parse(parsed.data) as unknown } : parsed;
    });
  }
}

function latest(): FakeWebSocket {
  const ws = FakeWebSocket.instances.at(-1);
  if (!ws) throw new Error('no socket');
  return ws;
}

function setup(overrides: Partial<OnchainPriceStreamOptions> = {}) {
  const stream = createOnchainPriceStream({
    apiKey: API_KEY,
    WebSocketImpl: FakeWebSocket,
    random: () => 0,
    now: () => 1_700_000_000_000,
    ...overrides,
  });
  const prices: OnchainPriceUpdate[] = [];
  const statuses: OnchainPriceStreamStatus[] = [];
  stream.onPrice((update) => prices.push(update));
  stream.onStatus((status) => statuses.push(status));
  return { stream, prices, statuses };
}

const setTokens = (addresses: string[], action = 'set_tokens') => ({
  command: 'message',
  identifier: IDENTIFIER,
  data: {
    'network_id:token_addresses': addresses.map((address) => `solana:${address}`),
    action,
  },
});

beforeEach(() => {
  FakeWebSocket.instances = [];
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('createOnchainPriceStream', () => {
  it('connects lazily with the key in the query string and runs the subscribe flow', () => {
    const { stream, statuses } = setup();
    expect(FakeWebSocket.instances).toHaveLength(0);

    stream.subscribe([MINT_A, MINT_A, ` ${MINT_B} `]);
    const ws = latest();
    const url = new URL(ws.url);
    expect(`${url.protocol}//${url.host}${url.pathname}`).toBe('wss://stream.coingecko.com/v1');
    expect(url.searchParams.get('x_cg_pro_api_key')).toBe(API_KEY);

    ws.open();
    expect(ws.sentJson()).toEqual([{ command: 'subscribe', identifier: IDENTIFIER }]);

    ws.receive({ type: 'welcome' });
    ws.confirm();
    expect(ws.sentJson()[1]).toEqual(setTokens([MINT_A, MINT_B]));
    expect(stream.status.state).toBe('subscribed');
    expect(statuses.map((status) => status.state)).toEqual(['connecting', 'open', 'subscribed']);
    for (const status of statuses) expect(JSON.stringify(status)).not.toContain(API_KEY);
  });

  it('sends set_tokens and unset_tokens for changes after confirmation', () => {
    const { stream } = setup();
    stream.subscribe([MINT_A]);
    const ws = latest();
    ws.open();
    ws.confirm();

    stream.subscribe([MINT_A, MINT_B]);
    stream.unsubscribe([MINT_A]);
    stream.unsubscribe([MINT_A]);
    const sent = ws.sentJson();
    expect(sent.slice(2)).toEqual([setTokens([MINT_B]), setTokens([MINT_A], 'unset_tokens')]);
    expect(stream.subscriptions).toEqual([MINT_B]);
  });

  it('chunks large token lists', () => {
    const { stream } = setup({ maxTokensPerMessage: 1 });
    stream.subscribe([MINT_A, MINT_B]);
    const ws = latest();
    ws.open();
    ws.confirm();
    expect(ws.sentJson().slice(1)).toEqual([setTokens([MINT_A]), setTokens([MINT_B])]);
  });

  it('emits normalized price updates for subscribed tokens only', () => {
    const { stream, prices } = setup();
    stream.subscribe([MINT_A]);
    const ws = latest();
    ws.open();
    ws.confirm();

    ws.receive({
      c: 'G1',
      n: 'solana',
      ta: MINT_A,
      p: 187.25,
      pp: '-1.5',
      m: 1_000_000,
      v: 5_000,
      t: 1_700_000_100,
    });
    // ActionCable-style wrapper, no timestamp.
    ws.receive({ identifier: IDENTIFIER, message: { c: 'G1', n: 'solana', ta: MINT_A, p: '1.1' } });
    // Not subscribed.
    ws.receive({ c: 'G1', n: 'solana', ta: MINT_B, p: 2 });

    expect(prices).toEqual([
      {
        network: 'solana',
        tokenAddress: MINT_A,
        priceUsd: 187.25,
        change24hPct: -1.5,
        marketCapUsd: 1_000_000,
        volume24hUsd: 5_000,
        ts: 1_700_000_100_000,
      },
      { network: 'solana', tokenAddress: MINT_A, priceUsd: 1.1, ts: 1_700_000_000_000 },
    ]);
  });

  it('ignores malformed messages and survives throwing listeners', () => {
    const { stream, prices } = setup();
    stream.onPrice(() => {
      throw new Error('listener bug');
    });
    stream.subscribe([MINT_A]);
    const ws = latest();
    ws.open();
    ws.confirm();

    for (const bad of [
      'not json',
      '[]',
      'null',
      { c: 'G1', ta: MINT_A },
      { c: 'G1', ta: MINT_A, p: 'abc' },
      { c: 'G1', ta: MINT_A, p: -1 },
      { c: 'X9', ta: MINT_A, p: 1 },
      { code: 2000, message: 'Unsubscription is successful for all tokens' },
      { type: 'unknown' },
    ]) {
      expect(() => ws.receive(bad)).not.toThrow();
    }
    ws.onmessage?.({ data: 42 });
    expect(prices).toEqual([]);
    expect(stream.status.state).toBe('subscribed');

    expect(() => ws.receive({ c: 'G1', n: 'solana', ta: MINT_A, p: 3 })).not.toThrow();
    expect(prices).toHaveLength(1);
  });

  it('reconnects with backoff and resubscribes every token', () => {
    const { stream, statuses } = setup({
      reconnect: { initialDelayMs: 1_000, maxDelayMs: 4_000, factor: 2, jitter: 0 },
    });
    stream.subscribe([MINT_A, MINT_B]);
    const first = latest();
    first.open();
    first.confirm();

    first.drop(1006);
    expect(stream.status).toMatchObject({ state: 'reconnecting', attempt: 1, retryInMs: 1_000 });
    vi.advanceTimersByTime(999);
    expect(FakeWebSocket.instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeWebSocket.instances).toHaveLength(2);

    // Second attempt fails before opening: the delay doubles.
    latest().drop(1006);
    expect(stream.status).toMatchObject({ attempt: 2, retryInMs: 2_000 });
    vi.advanceTimersByTime(2_000);
    const third = latest();
    expect(FakeWebSocket.instances).toHaveLength(3);
    third.open();
    third.confirm();
    expect(third.sentJson()).toEqual([
      { command: 'subscribe', identifier: IDENTIFIER },
      setTokens([MINT_A, MINT_B]),
    ]);
    expect(stream.status).toEqual({ state: 'subscribed', attempt: 0 });
    expect(statuses.some((status) => status.state === 'reconnecting')).toBe(true);
  });

  it('gives up with rejected after too many consecutive failures', () => {
    const { stream } = setup({
      reconnect: { initialDelayMs: 10, maxDelayMs: 10, maxConsecutiveFailures: 2 },
    });
    stream.subscribe([MINT_A]);
    latest().drop();
    vi.advanceTimersByTime(10);
    latest().drop();
    vi.advanceTimersByTime(10);
    latest().drop();
    expect(stream.status.state).toBe('rejected');
    vi.advanceTimersByTime(60_000);
    expect(FakeWebSocket.instances).toHaveLength(3);
  });

  it.each([
    ['reject_subscription', { identifier: IDENTIFIER, type: 'reject_subscription' }],
    [
      'disconnect without reconnect',
      { type: 'disconnect', reason: 'unauthorized', reconnect: false },
    ],
    ['auth error message', { code: 4003, message: 'Invalid API key' }],
  ])('stops for good on %s', (_name, message) => {
    const { stream } = setup();
    stream.subscribe([MINT_A]);
    const ws = latest();
    ws.open();
    ws.receive(message);
    expect(stream.status.state).toBe('rejected');
    expect(ws.closedWith?.code).toBe(1000);
    vi.advanceTimersByTime(120_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it('stops for good on a policy close code', () => {
    const { stream } = setup();
    stream.subscribe([MINT_A]);
    latest().drop(1008, 'policy');
    expect(stream.status).toMatchObject({ state: 'rejected' });
    expect(stream.status.reason).toContain('1008');
  });

  it('reconnects when a server disconnect allows it', () => {
    const { stream } = setup({ reconnect: { jitter: 0 } });
    stream.subscribe([MINT_A]);
    const ws = latest();
    ws.open();
    ws.confirm();
    ws.receive({ type: 'disconnect', reason: 'server_restart', reconnect: true });
    expect(stream.status.state).toBe('reconnecting');
    expect(ws.closedWith?.code).toBe(4000);
    vi.advanceTimersByTime(1_000);
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it('reconnects when JSON heartbeats stop', () => {
    const { stream } = setup({ idleTimeoutMs: 30_000, reconnect: { jitter: 0 } });
    stream.subscribe([MINT_A]);
    const ws = latest();
    ws.open();
    ws.confirm();
    // Without a JSON ping the watchdog stays off (pings may be protocol frames only).
    vi.advanceTimersByTime(60_000);
    expect(stream.status.state).toBe('subscribed');

    ws.receive({ type: 'ping', message: 1 });
    vi.advanceTimersByTime(29_000);
    ws.receive({ type: 'ping', message: 2 });
    vi.advanceTimersByTime(29_000);
    expect(stream.status.state).toBe('subscribed');
    vi.advanceTimersByTime(1_000);
    expect(stream.status.state).toBe('reconnecting');
    expect(stream.status.reason).toBe('heartbeat timeout');
  });

  it('close stops the socket, timers and listeners', () => {
    const { stream, prices } = setup();
    stream.subscribe([MINT_A]);
    const ws = latest();
    ws.open();
    ws.confirm();
    stream.close();
    expect(stream.status.state).toBe('closed');
    expect(ws.closedWith?.code).toBe(1000);
    ws.receive({ c: 'G1', n: 'solana', ta: MINT_A, p: 1 });
    ws.drop();
    vi.advanceTimersByTime(120_000);
    expect(prices).toEqual([]);
    expect(FakeWebSocket.instances).toHaveLength(1);
    stream.subscribe([MINT_B]);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it('decodes binary frames', async () => {
    const { stream, prices } = setup();
    stream.subscribe([MINT_A]);
    const ws = latest();
    ws.open();
    ws.confirm();
    const bytes = new TextEncoder().encode(JSON.stringify({ c: 'G1', ta: MINT_A, p: 9 }));
    ws.onmessage?.({ data: bytes.buffer });
    await vi.runAllTimersAsync();
    expect(prices.map((update) => update.priceUsd)).toEqual([9]);
  });

  it('requires an API key', () => {
    expect(() => createOnchainPriceStream({ apiKey: ' ', WebSocketImpl: FakeWebSocket })).toThrow(
      'apiKey is required',
    );
  });
});

describe('backoffDelay', () => {
  const options = { initialDelayMs: 1_000, maxDelayMs: 30_000, factor: 2, jitter: 0.5 };

  it('grows exponentially up to the cap', () => {
    const delays = [1, 2, 3, 4, 5, 6, 7].map((attempt) => backoffDelay(attempt, options, () => 0));
    expect(delays).toEqual([1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000]);
  });

  it('removes up to the jitter fraction', () => {
    expect(backoffDelay(1, options, () => 1)).toBe(500);
    expect(backoffDelay(6, options, () => 0.5)).toBe(22_500);
  });
});
