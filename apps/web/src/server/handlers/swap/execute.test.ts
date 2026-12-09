import { cacheKeys, createMemoryCache } from '@reiy/cache';
import type { Cache } from '@reiy/cache';
import { JupiterHttpError } from '@reiy/jupiter';
import type { JupiterClient, JupiterExecuteResult } from '@reiy/jupiter';
import { PublicKey } from '@solana/web3.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { withErrorHandling } from '@/server/http';
import { handleSwapExecute } from './execute';
import type { SwapExecuteDeps } from './execute';

const address = (byte: number) => new PublicKey(new Uint8Array(32).fill(byte)).toBase58();
const TAKER = address(9);
const OTHER_WALLET = address(10);
const SIGNATURE = '5'.repeat(88);
const SIGNED_TX = 'AQABAgME';

const SUCCESS: JupiterExecuteResult = {
  ok: true,
  status: 'Success',
  signature: SIGNATURE,
  slot: '300000000',
  totalInputAmount: '25000000',
  totalOutputAmount: '123456',
  inputAmountResult: '25000000',
  outputAmountResult: '123456',
};

const FAILURE: JupiterExecuteResult = {
  ok: false,
  status: 'Failed',
  code: -1005,
  message: 'Transaction expired',
  signature: SIGNATURE,
};

const ALL_KEYS = [
  cacheKeys.walletBalances(TAKER),
  cacheKeys.walletPnl(TAKER),
  cacheKeys.walletBalances(OTHER_WALLET),
  cacheKeys.walletPnl(OTHER_WALLET),
  'cg:rwa:markets',
];

let cache: Cache;
let execute: ReturnType<typeof vi.fn<JupiterClient['execute']>>;
let deps: SwapExecuteDeps;

async function cachedKeys(): Promise<string[]> {
  const present: string[] = [];
  for (const key of ALL_KEYS) {
    if ((await cache.get(key)) !== null) present.push(key);
  }
  return present;
}

function executeBody(overrides: Record<string, unknown> = {}) {
  return { signedTransaction: SIGNED_TX, requestId: 'req-123', taker: TAKER, ...overrides };
}

const handler = withErrorHandling(handleSwapExecute);

async function run(body: unknown) {
  const request = new Request('http://localhost/api/swap/execute', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  const response = await handler(request, deps);
  const json = (await response.json()) as {
    data?: Record<string, unknown>;
    error?: { code: string; message: string; details?: unknown };
  };
  return { response, status: response.status, json };
}

beforeEach(async () => {
  cache = createMemoryCache();
  for (const key of ALL_KEYS) await cache.set(key, { cached: true }, 60);
  execute = vi.fn<JupiterClient['execute']>(async () => SUCCESS);
  deps = { cache, jupiter: { getOrder: vi.fn(), execute } as unknown as JupiterClient };
});

describe('POST /api/swap/execute', () => {
  it('forwards only the signed transaction and requestId to Jupiter', async () => {
    await run(executeBody());
    expect(execute).toHaveBeenCalledTimes(1);
    expect(execute.mock.calls[0]![0]).toStrictEqual({
      signedTransaction: SIGNED_TX,
      requestId: 'req-123',
    });
  });

  it('returns Success and deletes exactly the taker wallet keys', async () => {
    const { response, status, json } = await run(executeBody());

    expect(status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(json).toStrictEqual({
      data: {
        status: 'Success',
        signature: SIGNATURE,
        slot: '300000000',
        totalInputAmount: '25000000',
        totalOutputAmount: '123456',
        inputAmountResult: '25000000',
        outputAmountResult: '123456',
      },
    });
    expect(await cachedKeys()).toStrictEqual([
      cacheKeys.walletBalances(OTHER_WALLET),
      cacheKeys.walletPnl(OTHER_WALLET),
      'cg:rwa:markets',
    ]);
  });

  it('still returns Success when the cache cannot be invalidated', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    deps.cache = { ...cache, del: vi.fn(async () => Promise.reject(new Error('redis down'))) };

    const { status, json } = await run(executeBody());

    expect(status).toBe(200);
    expect(json.data?.status).toBe('Success');
    expect(error).toHaveBeenCalled();
  });

  it('returns Failed with code, message and signature and keeps the cache', async () => {
    execute.mockResolvedValue(FAILURE);
    const { status, json } = await run(executeBody());

    expect(status).toBe(200);
    expect(json).toStrictEqual({
      data: {
        status: 'Failed',
        code: -1005,
        message: 'Transaction expired',
        signature: SIGNATURE,
      },
    });
    expect(await cachedKeys()).toStrictEqual(ALL_KEYS);
  });

  it('reports Failed even when Jupiter used another failure status', async () => {
    execute.mockResolvedValue({ ...FAILURE, status: 'Error', signature: null, code: null });
    const { json } = await run(executeBody());
    expect(json.data).toStrictEqual({
      status: 'Failed',
      code: null,
      message: 'Transaction expired',
      signature: null,
    });
    expect(await cachedKeys()).toStrictEqual(ALL_KEYS);
  });

  it('maps an HTTP error with a signature to 502 with the signature and invalidates the taker', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    execute.mockRejectedValue(
      new JupiterHttpError(500, 'POST /execute failed with HTTP 500', -1, SIGNATURE),
    );

    const { status, json } = await run(executeBody());

    expect(status).toBe(502);
    expect(json.error?.code).toBe('UPSTREAM_ERROR');
    expect(json.error?.details).toStrictEqual({ signature: SIGNATURE, code: -1 });
    expect(await cachedKeys()).toStrictEqual([
      cacheKeys.walletBalances(OTHER_WALLET),
      cacheKeys.walletPnl(OTHER_WALLET),
      'cg:rwa:markets',
    ]);
  });

  it('maps an HTTP error without a signature to a generic 502 and keeps the cache', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    execute.mockRejectedValue(new JupiterHttpError(500, 'POST /execute failed with HTTP 500'));

    const { status, json } = await run(executeBody());

    expect(status).toBe(502);
    expect(json.error).toStrictEqual({
      code: 'UPSTREAM_ERROR',
      message: 'jupiter request failed',
    });
    expect(await cachedKeys()).toStrictEqual(ALL_KEYS);
  });

  it('maps a Jupiter rate limit to 429', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    execute.mockRejectedValue(new JupiterHttpError(429, 'POST /execute failed with HTTP 429'));
    const { status } = await run(executeBody());
    expect(status).toBe(429);
  });

  it.each([
    ['an extra key', executeBody({ issuer: 'xstocks' })],
    ['a missing requestId', { signedTransaction: SIGNED_TX, taker: TAKER }],
    ['a missing taker', { signedTransaction: SIGNED_TX, requestId: 'req-123' }],
    ['a missing signedTransaction', { requestId: 'req-123', taker: TAKER }],
    ['a non-base64 transaction', executeBody({ signedTransaction: 'not base64!' })],
    ['a badly padded transaction', executeBody({ signedTransaction: 'AQA' })],
    ['an empty transaction', executeBody({ signedTransaction: '' })],
    ['a numeric transaction', executeBody({ signedTransaction: 123 })],
    ['a blank requestId', executeBody({ requestId: '   ' })],
    ['a numeric requestId', executeBody({ requestId: 1 })],
    ['an invalid taker', executeBody({ taker: 'nope' })],
    ['a null body', null],
  ])('returns 400 for %s without calling Jupiter', async (_label, body) => {
    const { status, json } = await run(body);
    expect(status).toBe(400);
    expect(json.error?.code).toBe('BAD_REQUEST');
    expect(execute).not.toHaveBeenCalled();
    expect(await cachedKeys()).toStrictEqual(ALL_KEYS);
  });

  it('returns 400 for an invalid JSON body', async () => {
    const { status, json } = await run('{"signedTransaction":');
    expect(status).toBe(400);
    expect(json.error?.code).toBe('BAD_REQUEST');
    expect(execute).not.toHaveBeenCalled();
  });

  it('returns 400 for an oversized body', async () => {
    const { status } = await run(executeBody({ signedTransaction: 'A'.repeat(20_000) }));
    expect(status).toBe(400);
    expect(execute).not.toHaveBeenCalled();
  });
});
