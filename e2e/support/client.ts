import { Keypair } from '@solana/web3.js';
import { expect } from 'vitest';
import { BFF_URL, DUMMY_SECRETS, MOCK_URL } from './env';

export interface BffResponse<T = unknown> {
  status: number;
  headers: Headers;
  text: string;
  /** Parsed JSON body, or undefined when the body is empty or not JSON. */
  body: T;
}

export interface BffRequestInit {
  method?: string;
  /** Sent as JSON when it is not a string. */
  body?: unknown;
  headers?: Record<string, string>;
  /** Value of `x-vercel-ip-country`. */
  country?: string;
}

/** Fails the current test when any dummy upstream key appears in a BFF response. */
export function expectNoSecrets(text: string): void {
  for (const [name, secret] of Object.entries(DUMMY_SECRETS)) {
    expect(text.includes(secret), `the ${name} API key leaked into a BFF response`).toBe(false);
  }
}

/**
 * Calls the BFF. Every response body is checked for leaked API keys, so each test covers that
 * invariant for free.
 */
export async function bff<T = unknown>(
  path: string,
  init: BffRequestInit = {},
): Promise<BffResponse<T>> {
  const headers: Record<string, string> = { ...init.headers };
  if (init.country !== undefined) headers['x-vercel-ip-country'] = init.country;
  let body: string | undefined;
  if (init.body !== undefined) {
    body = typeof init.body === 'string' ? init.body : JSON.stringify(init.body);
    headers['content-type'] ??= 'application/json';
  }
  const response = await fetch(`${BFF_URL}${path}`, {
    method: init.method ?? (body === undefined ? 'GET' : 'POST'),
    headers,
    body,
    redirect: 'manual',
  });
  const text = await response.text();
  expectNoSecrets(text);
  let parsed: unknown;
  try {
    parsed = text === '' ? undefined : JSON.parse(text);
  } catch {
    parsed = undefined;
  }
  return { status: response.status, headers: response.headers, text, body: parsed as T };
}

/** Asserts the BFF error body `{ error: { code, message } }`. */
export function expectApiError(response: BffResponse, status: number, code: string): void {
  expect(response.status, response.text).toBe(status);
  expect(response.body).toMatchObject({ error: { code, message: expect.any(String) } });
}

export interface RecordedRequest {
  seq: number;
  upstream: 'coingecko' | 'jupiter' | 'marketstack' | 'finnhub' | 'solana' | 'unknown';
  method: string;
  path: string;
  url: string;
  query: Record<string, string | string[]>;
  headers: Record<string, string>;
  body: unknown;
  rpcMethods?: string[];
  status?: number;
}

/** Control API of the mock upstream. */
export const mock = {
  /** Current sequence number: pass it to `requests` to see only what happened afterwards. */
  async mark(): Promise<number> {
    const response = await fetch(`${MOCK_URL}/__requests?since=${Number.MAX_SAFE_INTEGER}`);
    const { seq } = (await response.json()) as { seq: number };
    return seq;
  },

  /**
   * Requests the mock recorded. Direct probes from the mock sanity tests (`x-e2e-probe`) are left
   * out unless `includeProbes` is set, so callers only see what the BFF sent.
   */
  async requests(
    filter: {
      since?: number;
      upstream?: RecordedRequest['upstream'];
      includeProbes?: boolean;
    } = {},
  ): Promise<RecordedRequest[]> {
    const params = new URLSearchParams({ since: String(filter.since ?? 0) });
    if (filter.upstream) params.set('upstream', filter.upstream);
    const response = await fetch(`${MOCK_URL}/__requests?${params.toString()}`);
    const { requests } = (await response.json()) as { requests: RecordedRequest[] };
    return filter.includeProbes
      ? requests
      : requests.filter((request) => request.headers['x-e2e-probe'] === undefined);
  },

  async reset(): Promise<void> {
    await fetch(`${MOCK_URL}/__reset`, { method: 'POST' });
  },

  /** Sets the onchain USD price CoinGecko reports for a mint; `null` restores the fixture. */
  async setPrice(mint: string, priceUsd: string | null): Promise<void> {
    const response = await fetch(`${MOCK_URL}/__prices`, {
      method: 'POST',
      body: JSON.stringify({ mint, priceUsd }),
    });
    expect(response.status, await response.text()).toBe(200);
  },
};

/** Recorded Solana RPC calls of one JSON-RPC method. */
export function rpcCalls(requests: RecordedRequest[], method: string): RecordedRequest[] {
  return requests.filter((r) => r.upstream === 'solana' && r.rpcMethods?.includes(method));
}

/**
 * A random integer in [min, max] for query params, so a test's cache key is not already warm
 * (the BFF memory cache lives as long as the web container, which may serve several runs).
 */
export function uniqueInt(min = 1000, max = 999_999): number {
  return min + Math.floor(Math.random() * (max - min + 1));
}

/** A fresh, valid wallet address, so per-wallet cache entries never collide between tests. */
export function freshAddress(): string {
  return Keypair.generate().publicKey.toBase58();
}
