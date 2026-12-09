import { SOLANA_NETWORK } from './helpers.js';
import {
  COINGECKO_WS_DEFAULT_URL,
  buildStreamUrl,
  parseServerMessage,
  subscribeCommand,
  tokensCommand,
} from './stream-protocol.js';
import type { OnchainPriceUpdate, ServerMessage } from './stream-protocol.js';

/** The subset of the WHATWG WebSocket the stream uses, so tests can pass a fake. */
export interface WebSocketLike {
  readonly readyState: number;
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

export type WebSocketConstructor = new (url: string) => WebSocketLike;

export type OnchainPriceStreamState =
  | 'idle'
  | 'connecting'
  | 'open'
  | 'subscribed'
  | 'reconnecting'
  /** The server refused us (auth, plan) or kept failing; the stream stopped for good. */
  | 'rejected'
  | 'closed';

export interface OnchainPriceStreamStatus {
  state: OnchainPriceStreamState;
  /** Reconnect attempts since the last confirmed subscription. */
  attempt: number;
  /** Why the stream is reconnecting or stopped. Never contains the API key. */
  reason?: string;
  /** Delay before the next connect attempt, while `reconnecting`. */
  retryInMs?: number;
}

export interface ReconnectOptions {
  /** First retry delay. Default 1 000 ms. */
  initialDelayMs?: number;
  /** Cap on the retry delay. Default 30 000 ms. */
  maxDelayMs?: number;
  /** Default 2. */
  factor?: number;
  /** Fraction of the delay that is randomized, 0..1. Default 0.3. */
  jitter?: number;
  /** Consecutive failed attempts before the stream gives up with `rejected`. Default 10. */
  maxConsecutiveFailures?: number;
}

export interface OnchainPriceStreamOptions {
  /** Pro API key. The stream API is paid-plan only. */
  apiKey: string;
  /** Default `wss://stream.coingecko.com/v1`. */
  url?: string;
  /** GeckoTerminal network id of every token. Default `solana`. */
  network?: string;
  /** Default: the global `WebSocket` (Node 22+). */
  WebSocketImpl?: WebSocketConstructor;
  reconnect?: ReconnectOptions;
  /**
   * After the server has sent a JSON ping, reconnect when nothing arrives for this long.
   * Default 30 000 ms (the docs say pings come every 10 s). 0 disables the watchdog.
   */
  idleTimeoutMs?: number;
  /** Max addresses per set_tokens message. Default 50. */
  maxTokensPerMessage?: number;
  /** Milliseconds since the epoch; stamps updates that carry no time. */
  now?: () => number;
  /** 0..1, for jitter. Default Math.random. */
  random?: () => number;
}

export interface OnchainPriceStream {
  /** Adds tokens. Connects on the first call. */
  subscribe(addresses: readonly string[]): void;
  unsubscribe(addresses: readonly string[]): void;
  /** Returns a function that removes the listener. */
  onPrice(listener: (update: OnchainPriceUpdate) => void): () => void;
  onStatus(listener: (status: OnchainPriceStreamStatus) => void): () => void;
  readonly status: OnchainPriceStreamStatus;
  readonly subscriptions: readonly string[];
  close(): void;
}

const WS_OPEN = 1;
const DEFAULT_RECONNECT: Required<ReconnectOptions> = {
  initialDelayMs: 1_000,
  maxDelayMs: 30_000,
  factor: 2,
  jitter: 0.3,
  maxConsecutiveFailures: 10,
};
const DEFAULT_IDLE_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_TOKENS_PER_MESSAGE = 50;
/** Close codes that mean the server will not take us back (policy, unauthorized, forbidden). */
const FATAL_CLOSE_CODES = new Set([1008, 4001, 4003, 4401, 4403]);

/** Retry delay for attempt `attempt` (1-based): capped exponential backoff with jitter. */
export function backoffDelay(
  attempt: number,
  options: Required<Pick<ReconnectOptions, 'initialDelayMs' | 'maxDelayMs' | 'factor' | 'jitter'>>,
  random: () => number = Math.random,
): number {
  const exponential = options.initialDelayMs * options.factor ** Math.max(0, attempt - 1);
  const capped = Math.min(options.maxDelayMs, exponential);
  const jitter = Math.min(1, Math.max(0, options.jitter));
  return Math.max(0, Math.round(capped * (1 - jitter * random())));
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

function unref(timer: unknown): void {
  (timer as { unref?: () => void } | undefined)?.unref?.();
}

/**
 * Client for the CoinGecko `OnchainSimpleTokenPrice` stream. Keeps one connection, reconnects
 * with capped exponential backoff and jitter, and re-sends the token list after every
 * reconnect. Bad messages and listener errors never reach callers.
 */
export function createOnchainPriceStream(options: OnchainPriceStreamOptions): OnchainPriceStream {
  const { apiKey } = options;
  if (typeof apiKey !== 'string' || apiKey.trim() === '') {
    throw new Error('CoinGecko stream apiKey is required');
  }
  const url = options.url ?? COINGECKO_WS_DEFAULT_URL;
  // Validates the URL up front; the result holds the key, so it is only passed to the socket.
  const connectUrl = buildStreamUrl(url, apiKey);
  const network = options.network ?? SOLANA_NETWORK;
  const reconnect = { ...DEFAULT_RECONNECT, ...options.reconnect };
  const idleTimeoutMs = options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
  const maxTokens = Math.max(1, options.maxTokensPerMessage ?? DEFAULT_MAX_TOKENS_PER_MESSAGE);
  const now = options.now ?? Date.now;
  const random = options.random ?? Math.random;
  const WebSocketImpl =
    options.WebSocketImpl ??
    (globalThis as unknown as { WebSocket?: WebSocketConstructor }).WebSocket;

  const desired = new Set<string>();
  const priceListeners = new Set<(update: OnchainPriceUpdate) => void>();
  const statusListeners = new Set<(status: OnchainPriceStreamStatus) => void>();

  let socket: WebSocketLike | null = null;
  let confirmed = false;
  let failures = 0;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let watchdogArmed = false;
  let status: OnchainPriceStreamStatus = { state: 'idle', attempt: 0 };

  const redact = (text: string) => text.split(apiKey).join('[redacted]');

  function setStatus(next: OnchainPriceStreamStatus): void {
    status = next.reason === undefined ? next : { ...next, reason: redact(next.reason) };
    for (const listener of statusListeners) {
      try {
        listener(status);
      } catch {
        // A listener error must not break the stream.
      }
    }
  }

  function send(data: string): void {
    if (!socket || socket.readyState !== WS_OPEN) return;
    try {
      socket.send(data);
    } catch {
      // The close handler reconnects.
    }
  }

  function sendTokens(addresses: readonly string[], action: 'set_tokens' | 'unset_tokens'): void {
    for (const group of chunk(addresses, maxTokens)) send(tokensCommand(network, group, action));
  }

  function clearIdle(): void {
    if (idleTimer !== undefined) clearTimeout(idleTimer);
    idleTimer = undefined;
  }

  function touch(): void {
    if (!watchdogArmed || idleTimeoutMs <= 0) return;
    clearIdle();
    idleTimer = setTimeout(() => dropSocket('heartbeat timeout'), idleTimeoutMs);
    unref(idleTimer);
  }

  function detach(ws: WebSocketLike): void {
    ws.onopen = null;
    ws.onmessage = null;
    ws.onclose = null;
    ws.onerror = null;
  }

  /** Abandons the current socket and schedules a reconnect. */
  function dropSocket(reason: string): void {
    const ws = socket;
    socket = null;
    confirmed = false;
    clearIdle();
    watchdogArmed = false;
    if (ws) {
      detach(ws);
      try {
        ws.close(4000, 'reconnect');
      } catch {
        // Already closed.
      }
    }
    scheduleReconnect(reason);
  }

  function stop(state: 'rejected' | 'closed', reason?: string): void {
    if (reconnectTimer !== undefined) clearTimeout(reconnectTimer);
    reconnectTimer = undefined;
    clearIdle();
    const ws = socket;
    socket = null;
    confirmed = false;
    if (ws) {
      detach(ws);
      try {
        ws.close(1000, 'client closed');
      } catch {
        // Already closed.
      }
    }
    setStatus({ state, attempt: failures, ...(reason !== undefined && { reason }) });
  }

  function scheduleReconnect(reason: string): void {
    if (status.state === 'closed' || status.state === 'rejected') return;
    failures += 1;
    if (failures > reconnect.maxConsecutiveFailures) {
      stop('rejected', `gave up after ${failures - 1} failed attempts (${reason})`);
      return;
    }
    const retryInMs = backoffDelay(failures, reconnect, random);
    if (reconnectTimer !== undefined) clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(() => {
      reconnectTimer = undefined;
      connect();
    }, retryInMs);
    unref(reconnectTimer);
    setStatus({ state: 'reconnecting', attempt: failures, reason, retryInMs });
  }

  function canonicalAddress(address: string): string | undefined {
    if (desired.has(address)) return address;
    const lower = address.toLowerCase();
    for (const candidate of desired) if (candidate.toLowerCase() === lower) return candidate;
    return undefined;
  }

  function handle(message: ServerMessage): void {
    switch (message.kind) {
      case 'ping':
        watchdogArmed = true;
        return;
      case 'confirm_subscription':
        confirmed = true;
        failures = 0;
        setStatus({ state: 'subscribed', attempt: 0 });
        if (desired.size > 0) sendTokens([...desired], 'set_tokens');
        return;
      case 'reject_subscription':
        stop('rejected', 'subscription rejected (check the API plan)');
        return;
      case 'disconnect':
        if (message.reconnect) dropSocket(`server disconnect: ${message.reason ?? 'unknown'}`);
        else stop('rejected', `server disconnect: ${message.reason ?? 'unknown'}`);
        return;
      case 'error':
        if (message.fatal) stop('rejected', `server error: ${message.message}`);
        return;
      case 'price': {
        const address = canonicalAddress(message.update.tokenAddress);
        if (address === undefined) return;
        const update = { ...message.update, tokenAddress: address };
        for (const listener of priceListeners) {
          try {
            listener(update);
          } catch {
            // A listener error must not break the stream.
          }
        }
        return;
      }
      default:
        return;
    }
  }

  async function onMessage(data: unknown): Promise<void> {
    let text: string | undefined;
    if (typeof data === 'string') text = data;
    else if (data instanceof ArrayBuffer || ArrayBuffer.isView(data)) {
      text = new TextDecoder().decode(data as ArrayBuffer | ArrayBufferView);
    } else if (typeof Blob !== 'undefined' && data instanceof Blob) {
      text = await data.text();
    }
    if (text === undefined) return;
    handle(parseServerMessage(text, now));
  }

  function connect(): void {
    if (status.state === 'closed' || status.state === 'rejected') return;
    if (!WebSocketImpl) {
      stop('rejected', 'no WebSocket implementation available');
      return;
    }
    setStatus({ state: 'connecting', attempt: failures });
    let ws: WebSocketLike;
    try {
      ws = new WebSocketImpl(connectUrl);
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'unknown error';
      scheduleReconnect(`connect failed: ${detail}`);
      return;
    }
    socket = ws;
    ws.onopen = () => {
      if (socket !== ws) return;
      setStatus({ state: 'open', attempt: failures });
      send(subscribeCommand());
    };
    ws.onmessage = (event) => {
      if (socket !== ws) return;
      touch();
      onMessage(event.data).catch(() => undefined);
    };
    ws.onerror = () => {
      // The close event follows and carries the details.
    };
    ws.onclose = (event) => {
      if (socket !== ws) return;
      socket = null;
      confirmed = false;
      clearIdle();
      watchdogArmed = false;
      const code = event.code ?? 1006;
      const reason = `closed with code ${code}${event.reason ? ` (${event.reason})` : ''}`;
      if (FATAL_CLOSE_CODES.has(code)) stop('rejected', reason);
      else scheduleReconnect(reason);
    };
  }

  function normalize(addresses: readonly string[]): string[] {
    const result: string[] = [];
    for (const address of addresses) {
      if (typeof address !== 'string') continue;
      const trimmed = address.trim();
      if (trimmed !== '' && !result.includes(trimmed)) result.push(trimmed);
    }
    return result;
  }

  return {
    subscribe(addresses) {
      const added = normalize(addresses).filter((address) => !desired.has(address));
      for (const address of added) desired.add(address);
      if (status.state === 'idle') {
        connect();
        return;
      }
      if (confirmed && added.length > 0) sendTokens(added, 'set_tokens');
    },

    unsubscribe(addresses) {
      const removed = normalize(addresses).filter((address) => desired.delete(address));
      if (confirmed && removed.length > 0) sendTokens(removed, 'unset_tokens');
    },

    onPrice(listener) {
      priceListeners.add(listener);
      return () => priceListeners.delete(listener);
    },

    onStatus(listener) {
      statusListeners.add(listener);
      return () => statusListeners.delete(listener);
    },

    get status() {
      return status;
    },

    get subscriptions() {
      return [...desired];
    },

    close() {
      if (status.state === 'closed') return;
      stop('closed');
    },
  };
}
