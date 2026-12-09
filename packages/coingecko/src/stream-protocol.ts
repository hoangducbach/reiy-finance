/**
 * Wire protocol of the CoinGecko WebSocket API (beta) for the
 * `OnchainSimpleTokenPrice` channel (channel code `G1`).
 *
 * Sources:
 * - https://docs.coingecko.com/websocket
 * - https://docs.coingecko.com/websocket/onchainsimpletokenprice
 * - https://docs.coingecko.com/websocket/asyncapi.json
 *
 * Verified from the docs: the endpoint, the `x_cg_pro_api_key` query param,
 * the `subscribe` command with a JSON-encoded `identifier`, the
 * `confirm_subscription` reply, the `message` command whose JSON-encoded `data`
 * carries `network_id:token_addresses` and `action: set_tokens | unset_tokens`,
 * and the update keys `c` (channel code), `n` (network), `ta` (token address),
 * `p` (USD price), `pp` (24h change %), `m` (USD market cap).
 *
 * Confirmed against the live stream on 2026-12-09 with a pro key (frames are
 * kept as regression fixtures in stream-protocol.test.ts): the socket first
 * sends `{ code: 3000, message: 'Connection established' }` and a `welcome`;
 * each token gets a `{ code: 2000, message: 'Subscription successful ...' }`
 * ack; updates arrive bare with `t` in seconds, `v` as 24h USD volume, plus
 * `pa` (top pool), `r` and `tr` (reserves), which are not used; the server
 * sends JSON `{ type: 'ping' }` every 10 s and kept the socket open without
 * replies.
 *
 * TODO(coingecko-ws): the exact shape of auth and plan errors is still
 * unconfirmed (matched loosely below).
 * Parsing is tolerant on purpose: unknown or malformed messages are ignored.
 */

export const COINGECKO_WS_DEFAULT_URL = 'wss://stream.coingecko.com/v1';
export const ONCHAIN_SIMPLE_TOKEN_PRICE_CHANNEL = 'OnchainSimpleTokenPrice';
/** Channel code carried in the `c` field of every update. */
export const ONCHAIN_SIMPLE_TOKEN_PRICE_CODE = 'G1';
/** Query param that carries the pro API key. */
export const COINGECKO_WS_KEY_PARAM = 'x_cg_pro_api_key';

export type TokenAction = 'set_tokens' | 'unset_tokens';

/** One price update, normalized. */
export interface OnchainPriceUpdate {
  /** GeckoTerminal network id, for example `solana`. */
  network: string;
  /** Token address as the caller subscribed it. */
  tokenAddress: string;
  priceUsd: number;
  change24hPct?: number;
  marketCapUsd?: number;
  volume24hUsd?: number;
  /** Milliseconds since the epoch. */
  ts: number;
}

export type ServerMessage =
  | { kind: 'welcome' }
  | { kind: 'ping' }
  | { kind: 'confirm_subscription' }
  | { kind: 'reject_subscription' }
  | { kind: 'disconnect'; reason?: string; reconnect: boolean }
  | { kind: 'price'; update: OnchainPriceUpdate }
  /** An error message from the server; `fatal` when it looks like an auth or plan error. */
  | { kind: 'error'; message: string; fatal: boolean }
  | { kind: 'ignored' };

const IDENTIFIER = JSON.stringify({ channel: ONCHAIN_SIMPLE_TOKEN_PRICE_CHANNEL });
const AUTH_OR_PLAN_ERROR =
  /unauthori[sz]ed|forbidden|invalid api key|api key|access denied|not (?:allowed|permitted)|upgrade|plan/i;
/** Success code the server uses for unsubscribe replies. */
const SUCCESS_CODE = 2000;
/** Banner sent right after the socket opens (`{ code: 3000, message: 'Connection established' }`). */
const CONNECTED_CODE = 3000;
const MS_THRESHOLD = 1e12;

/** Stream URL with the key in the query string. Never log the result. */
export function buildStreamUrl(url: string, apiKey: string): string {
  const parsed = new URL(url);
  parsed.searchParams.set(COINGECKO_WS_KEY_PARAM, apiKey);
  return parsed.toString();
}

export function subscribeCommand(): string {
  return JSON.stringify({ command: 'subscribe', identifier: IDENTIFIER });
}

export function unsubscribeCommand(): string {
  return JSON.stringify({ command: 'unsubscribe', identifier: IDENTIFIER });
}

export function tokensCommand(
  network: string,
  addresses: readonly string[],
  action: TokenAction,
): string {
  return JSON.stringify({
    command: 'message',
    identifier: IDENTIFIER,
    data: JSON.stringify({
      'network_id:token_addresses': addresses.map((address) => `${network}:${address}`),
      action,
    }),
  });
}

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function tryJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** Finite number from a number or a numeric string, else undefined. */
function toNumber(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function toTimestampMs(value: unknown, fallback: number): number {
  const parsed = toNumber(value);
  if (parsed === undefined || parsed <= 0) return fallback;
  return parsed < MS_THRESHOLD ? Math.round(parsed * 1000) : Math.round(parsed);
}

function parsePrice(payload: JsonObject, now: () => number): OnchainPriceUpdate | undefined {
  if (payload.c !== undefined && payload.c !== ONCHAIN_SIMPLE_TOKEN_PRICE_CODE) return undefined;
  const tokenAddress = typeof payload.ta === 'string' ? payload.ta.trim() : '';
  const priceUsd = toNumber(payload.p);
  if (tokenAddress === '' || priceUsd === undefined || priceUsd < 0) return undefined;

  const update: OnchainPriceUpdate = {
    network: typeof payload.n === 'string' ? payload.n : '',
    tokenAddress,
    priceUsd,
    ts: toTimestampMs(payload.t, now()),
  };
  const change = toNumber(payload.pp);
  const marketCap = toNumber(payload.m);
  const volume = toNumber(payload.v);
  if (change !== undefined) update.change24hPct = change;
  if (marketCap !== undefined) update.marketCapUsd = marketCap;
  if (volume !== undefined) update.volume24hUsd = volume;
  return update;
}

/** ActionCable-style servers wrap channel payloads in `message`, sometimes as a JSON string. */
function unwrap(payload: JsonObject): JsonObject {
  const inner = payload.message;
  if (isObject(inner)) return inner;
  if (typeof inner === 'string') {
    const parsed = tryJson(inner);
    if (isObject(parsed)) return parsed;
  }
  return payload;
}

/** Classifies one text frame. Never throws. */
export function parseServerMessage(raw: string, now: () => number = Date.now): ServerMessage {
  const parsed = tryJson(raw);
  if (!isObject(parsed)) return { kind: 'ignored' };

  switch (parsed.type) {
    case 'welcome':
      return { kind: 'welcome' };
    case 'ping':
      return { kind: 'ping' };
    case 'confirm_subscription':
      return { kind: 'confirm_subscription' };
    case 'reject_subscription':
      return { kind: 'reject_subscription' };
    case 'disconnect':
      return {
        kind: 'disconnect',
        ...(typeof parsed.reason === 'string' && { reason: parsed.reason }),
        // ActionCable sends `reconnect: false` for auth failures.
        reconnect: parsed.reconnect !== false,
      };
    default:
      break;
  }

  const payload = unwrap(parsed);
  const update = parsePrice(payload, now);
  if (update) return { kind: 'price', update };

  const code = toNumber(payload.code);
  const text =
    typeof payload.message === 'string'
      ? payload.message
      : typeof payload.error === 'string'
        ? payload.error
        : undefined;
  if (code === SUCCESS_CODE) return { kind: 'ignored' };
  if (code === CONNECTED_CODE) return { kind: 'welcome' };
  if (text !== undefined && (code !== undefined || payload.error !== undefined)) {
    const fatal =
      code === 401 ||
      code === 403 ||
      code === 4001 ||
      code === 4003 ||
      AUTH_OR_PLAN_ERROR.test(text);
    return { kind: 'error', message: text, fatal };
  }
  return { kind: 'ignored' };
}
