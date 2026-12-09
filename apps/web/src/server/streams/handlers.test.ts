import type { TokenSafetyReport } from '@reiy/core';
import { MintAccountNotFoundError } from '@reiy/solana';
import { PublicKey } from '@solana/web3.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { withErrorHandling } from '@/server/http';
import { MAX_STREAM_MINTS, handlePriceStream, handleSafetyStream } from '@/server/streams/handlers';
import type { PriceListener, PriceSubscription } from '@/server/streams/prices';
import type { SafetyListener } from '@/server/streams/safety';
import { formatSseEvent } from '@/server/streams/sse';

const MINT_A = 'So11111111111111111111111111111111111111112';
const MINT_B = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

const REPORT: TokenSafetyReport = {
  mint: MINT_A,
  isToken2022: true,
  decimals: 8,
  isPaused: false,
  inMultiplierTransitionWindow: false,
  activeMultiplier: 1,
  permanentDelegate: null,
  transferHookProgramId: null,
  canTrade: true,
};

function fakePriceHub(snapshot: PriceSubscription['snapshot'] = []) {
  const listeners: PriceListener[] = [];
  const unsubscribe = vi.fn();
  const subscribe = vi.fn((_mints: readonly string[], listener: PriceListener) => {
    listeners.push(listener);
    // Emitted during subscribe: must reach the client after the snapshot.
    listener.onStatus({ source: 'websocket', connected: true });
    return {
      snapshot,
      status: { source: 'websocket', connected: false } as const,
      unsubscribe,
    };
  });
  return { hub: { subscribe }, subscribe, unsubscribe, listeners };
}

function fakeSafetyHub(result: TokenSafetyReport | Error = REPORT) {
  const listeners: SafetyListener[] = [];
  const unsubscribe = vi.fn();
  const subscribe = vi.fn(async (_mint: string, listener: SafetyListener) => {
    if (result instanceof Error) throw result;
    listeners.push(listener);
    return { snapshot: result, unsubscribe };
  });
  return { hub: { subscribe }, subscribe, unsubscribe, listeners };
}

const prices = withErrorHandling(handlePriceStream);
const safety = withErrorHandling(handleSafetyStream);

function request(path: string, controller = new AbortController()) {
  return {
    request: new Request(`http://localhost${path}`, { signal: controller.signal }),
    controller,
  };
}

/** Reads the body until `count` events (frames with an `event:` line) have arrived. */
async function readEvents(response: Response, count: number) {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let text = '';
  while ((text.match(/^event: /gm) ?? []).length < count) {
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
  }
  reader.releaseLock();
  return text;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('GET /api/stream/prices', () => {
  it('streams with SSE headers, a retry hint, the snapshot first, then pushes', async () => {
    const tick = { mint: MINT_A, priceUsd: 1.5, ts: 1 };
    const fake = fakePriceHub([tick]);
    const { request: req, controller } = request(`/api/stream/prices?mints=${MINT_A},${MINT_B}`);
    const response = await prices(req, () => fake.hub);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/event-stream; charset=utf-8');
    expect(response.headers.get('cache-control')).toBe('no-cache, no-transform');
    expect(response.headers.get('connection')).toBe('keep-alive');
    expect(response.headers.get('x-accel-buffering')).toBe('no');
    expect(fake.subscribe.mock.calls[0]?.[0]).toEqual([MINT_A, MINT_B]);

    fake.listeners[0]?.onPrice({ mint: MINT_B, priceUsd: 2, change24hPct: -1, ts: 2 });
    const text = await readEvents(response, 3);
    expect(text).toBe(
      'retry: 3000\n\n' +
        formatSseEvent('snapshot', {
          attribution: 'Powered by CoinGecko API',
          status: { source: 'websocket', connected: false },
          prices: [tick],
        }) +
        formatSseEvent('status', { source: 'websocket', connected: true }) +
        formatSseEvent('price', { mint: MINT_B, priceUsd: 2, change24hPct: -1, ts: 2 }),
    );

    controller.abort();
    expect(fake.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('dedupes and trims mints', async () => {
    const fake = fakePriceHub();
    const { request: req, controller } = request(
      `/api/stream/prices?mints=${MINT_A},%20${MINT_A},,${MINT_B}`,
    );
    await prices(req, () => fake.hub);
    expect(fake.subscribe.mock.calls[0]?.[0]).toEqual([MINT_A, MINT_B]);
    controller.abort();
  });

  it.each([
    ['missing mints', ''],
    ['empty list', '?mints=,'],
    ['invalid address', `?mints=${MINT_A},not-base58!`],
    [
      'too many mints',
      `?mints=${Array.from({ length: MAX_STREAM_MINTS + 1 }, (_, i) =>
        new PublicKey(new Uint8Array(32).fill(i + 1)).toBase58(),
      ).join(',')}`,
    ],
  ])('answers 400 JSON before streaming for %s', async (_name, query) => {
    const getHub = vi.fn(() => fakePriceHub().hub);
    const response = await prices(request(`/api/stream/prices${query}`).request, getHub);
    expect(response.status).toBe(400);
    expect(response.headers.get('content-type')).toContain('application/json');
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('BAD_REQUEST');
    expect(getHub).not.toHaveBeenCalled();
  });

  it('cleans up when the client cancels the stream', async () => {
    const fake = fakePriceHub();
    const response = await prices(
      request(`/api/stream/prices?mints=${MINT_A}`).request,
      () => fake.hub,
    );
    await response.body!.cancel();
    expect(fake.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('cleans up at once when the request is already aborted', async () => {
    const fake = fakePriceHub();
    const controller = new AbortController();
    controller.abort();
    await prices(request(`/api/stream/prices?mints=${MINT_A}`, controller).request, () => fake.hub);
    expect(fake.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('sends a heartbeat comment every 15 s and stops after abort', async () => {
    vi.useFakeTimers();
    const fake = fakePriceHub();
    const { request: req, controller } = request(`/api/stream/prices?mints=${MINT_A}`);
    const response = await prices(req, () => fake.hub);
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let text = '';
    while ((text.match(/^event: /gm) ?? []).length < 2) {
      const { value } = await reader.read();
      text += decoder.decode(value);
    }
    expect(text).not.toContain(': heartbeat');

    await vi.advanceTimersByTimeAsync(15_000);
    const { value } = await reader.read();
    expect(decoder.decode(value)).toBe(': heartbeat\n\n');

    controller.abort();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('GET /api/stream/safety', () => {
  it('sends the initial report, then pushes and cleans up on abort', async () => {
    const fake = fakeSafetyHub();
    const { request: req, controller } = request(`/api/stream/safety?mint=${MINT_A}`);
    const response = await safety(req, () => fake.hub);

    expect(response.headers.get('content-type')).toBe('text/event-stream; charset=utf-8');
    const blocked: TokenSafetyReport = {
      ...REPORT,
      canTrade: false,
      inMultiplierTransitionWindow: true,
      blockReason: 'MULTIPLIER_TRANSITION_WINDOW',
    };
    fake.listeners[0]?.(blocked);
    const text = await readEvents(response, 2);
    expect(text).toBe(
      'retry: 3000\n\n' + formatSseEvent('safety', REPORT) + formatSseEvent('safety', blocked),
    );

    controller.abort();
    expect(fake.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('answers 400 JSON for an invalid mint without touching the hub', async () => {
    const getHub = vi.fn(() => fakeSafetyHub().hub);
    const response = await safety(request('/api/stream/safety?mint=abc').request, getHub);
    expect(response.status).toBe(400);
    expect(getHub).not.toHaveBeenCalled();
  });

  it('maps hub errors to JSON responses before streaming', async () => {
    const fake = fakeSafetyHub(new MintAccountNotFoundError(MINT_A));
    const response = await safety(
      request(`/api/stream/safety?mint=${MINT_A}`).request,
      () => fake.hub,
    );
    expect(response.status).toBe(404);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('NOT_FOUND');
  });
});
