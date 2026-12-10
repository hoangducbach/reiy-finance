import { buildCommand } from '@reiy/core';
import type { Command } from '@reiy/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { withErrorHandling } from '@/server/http';
import { SSE_HEADERS, formatSseEvent } from '@/server/streams/sse';
import type { CommandListener } from './hub';
import { handleCommandStream } from './stream';
import { ASSET_ID, NVDAX, TAKER, safeReport } from './test-support';

const COMMAND: Command = buildCommand({
  type: 'buy_below_reference',
  asset: {
    assetId: ASSET_ID,
    assetName: 'NVIDIA',
    ticker: 'NVDA',
    assetImage: null,
    reference: { closeUsd: 100, date: '2026-12-08' },
    tokens: [],
  },
  token: {
    mint: NVDAX,
    symbol: 'NVDAx',
    issuerId: 'xstocks-ecosystem',
    priceUsd: 99,
    reserveUsd: 1_000_000,
    safety: safeReport(NVDAX),
  },
  session: 'REGULAR',
  updatedAt: '2026-12-08T16:00:00.000Z',
});

function fakeHub(snapshot: Command[] = [COMMAND]) {
  const listeners: CommandListener[] = [];
  const unsubscribe = vi.fn();
  const subscribe = vi.fn(
    async (listener: CommandListener, _options?: { wallet?: string | null }) => {
      listeners.push(listener);
      // Arrives before the stream is open: must reach the client after the snapshot.
      listener.onUpsert({ ...COMMAND, title: 'queued' });
      return { snapshot, unsubscribe };
    },
  );
  return { hub: { subscribe }, subscribe, unsubscribe, listeners };
}

const handler = withErrorHandling(handleCommandStream);

async function readEvents(response: Response, count: number): Promise<string> {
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

describe('GET /api/stream/commands', () => {
  it.each(['not-an-address', '', '0x1234'])(
    'rejects wallet=%j with 400 before touching the hub',
    async (wallet) => {
      const getHub = vi.fn();
      const response = await handler(
        new Request(`http://localhost/api/stream/commands?wallet=${encodeURIComponent(wallet)}`),
        getHub,
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: { code: 'BAD_REQUEST' } });
      expect(getHub).not.toHaveBeenCalled();
    },
  );

  it('streams the snapshot first, then queued and live events, with the SSE headers', async () => {
    const fake = fakeHub();
    const controller = new AbortController();
    const response = await handler(
      new Request('http://localhost/api/stream/commands', { signal: controller.signal }),
      () => fake.hub,
    );
    expect(response.status).toBe(200);
    for (const [name, value] of Object.entries(SSE_HEADERS)) {
      expect(response.headers.get(name)).toBe(value);
    }
    expect(fake.subscribe).toHaveBeenCalledWith(expect.anything(), { wallet: null });

    fake.listeners[0]!.onRemove({ id: COMMAND.id, reason: 'TRIGGER_GONE' });
    const text = await readEvents(response, 3);
    expect(text).toBe(
      'retry: 3000\n\n' +
        formatSseEvent('snapshot', {
          commands: [COMMAND],
          attribution: 'Powered by CoinGecko API',
        }) +
        formatSseEvent('upsert', { command: { ...COMMAND, title: 'queued' } }) +
        formatSseEvent('remove', { id: COMMAND.id, reason: 'TRIGGER_GONE' }),
    );
    controller.abort();
    expect(fake.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('passes a trimmed wallet to the hub', async () => {
    const fake = fakeHub([]);
    const controller = new AbortController();
    const response = await handler(
      new Request(`http://localhost/api/stream/commands?wallet=%20${TAKER}%20`, {
        signal: controller.signal,
      }),
      () => fake.hub,
    );
    expect(fake.subscribe).toHaveBeenCalledWith(expect.anything(), { wallet: TAKER });
    expect(await readEvents(response, 1)).toContain('"commands":[]');
    controller.abort();
  });

  it('sends heartbeats and releases the subscription once when the stream is cancelled', async () => {
    vi.useFakeTimers();
    const fake = fakeHub();
    const response = await handler(
      new Request('http://localhost/api/stream/commands'),
      () => fake.hub,
      {
        heartbeatMs: 1_000,
      },
    );
    const reader = response.body!.getReader();
    await vi.advanceTimersByTimeAsync(1_000);
    let text = '';
    while (!text.includes(': heartbeat')) {
      const { value } = await reader.read();
      text += new TextDecoder().decode(value);
    }
    await reader.cancel();
    await reader.cancel();
    expect(fake.unsubscribe).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('releases the subscription when the client is already gone', async () => {
    const fake = fakeHub();
    const controller = new AbortController();
    controller.abort();
    await handler(
      new Request('http://localhost/api/stream/commands', { signal: controller.signal }),
      () => fake.hub,
    );
    expect(fake.unsubscribe).toHaveBeenCalledTimes(1);
  });
});
