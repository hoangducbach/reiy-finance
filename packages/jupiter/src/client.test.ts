import { describe, expect, it, vi } from 'vitest';
import { UpstreamError } from '@reiy/core';
import {
  JupiterHttpError,
  JupiterNoQuoteError,
  buildOrderUrl,
  createJupiterClient,
  isGaslessOrder,
  parseOrderResponse,
} from './client.js';
import { JupiterValidationError } from './validation.js';
import type { JupiterClientOptions, JupiterOrderParams } from './types.js';

const API_KEY = 'test-secret-key-123';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const NVDA = 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh';
const TAKER = 'GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ';
const GAS_SPONSOR = 'gasTzr94Pmp4Gf8vknQnqxeYxdgwFjbgdJa4msYRpnB';
const REFERRAL = 'DkiqsTrw1u1bYFumumC7sCG2S8K25qc2vemJFHyW2wJc';

const ORDER_PARAMS: JupiterOrderParams = {
  inputMint: USDC,
  outputMint: NVDA,
  rawAmount: '25000000',
  taker: TAKER,
};

function orderBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    mode: 'ultra',
    inputMint: USDC,
    outputMint: NVDA,
    inAmount: '25000000',
    outAmount: '138000',
    otherAmountThreshold: '137300',
    slippageBps: 50,
    priceImpact: -0.01,
    router: 'metis',
    transactionVersion: 0,
    transaction: 'AQAB',
    lastValidBlockHeight: '300000000',
    gasless: false,
    signatureFeePayer: TAKER,
    signatureFeeLamports: 5000,
    prioritizationFeePayer: TAKER,
    prioritizationFeeLamports: 1000,
    rentFeePayer: TAKER,
    rentFeeLamports: 0,
    feeBps: 10,
    feeMint: USDC,
    platformFee: { amount: '25000', feeBps: 10, feeMint: USDC },
    requestId: 'req-1',
    taker: TAKER,
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function setup(
  response: Response | (() => Promise<Response>),
  options: Partial<JupiterClientOptions> = {},
) {
  const fetchMock = vi.fn<typeof fetch>(async () =>
    typeof response === 'function' ? response() : response,
  );
  const client = createJupiterClient({
    apiKey: API_KEY,
    baseUrl: 'https://api.jup.ag/swap/v2',
    fetch: fetchMock,
    ...options,
  });
  const call = (index = 0) => {
    const args = fetchMock.mock.calls[index];
    if (!args) throw new Error(`fetch call ${index} missing`);
    return { url: new URL(String(args[0])), init: args[1] ?? {} };
  };
  return { client, fetchMock, call };
}

describe('buildOrderUrl', () => {
  it('builds the /order URL with the documented query params', () => {
    const url = new URL(
      buildOrderUrl('https://api.jup.ag/swap/v2/', { ...ORDER_PARAMS, slippageBps: 75 }),
    );
    expect(url.origin + url.pathname).toBe('https://api.jup.ag/swap/v2/order');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      inputMint: USDC,
      outputMint: NVDA,
      amount: '25000000',
      taker: TAKER,
      slippageBps: '75',
    });
  });

  it('adds referralAccount and referralFee only when referral is given', () => {
    const plain = new URL(buildOrderUrl('https://api.jup.ag/swap/v2', ORDER_PARAMS));
    expect(plain.searchParams.has('referralAccount')).toBe(false);
    expect(plain.searchParams.has('referralFee')).toBe(false);

    const withReferral = new URL(
      buildOrderUrl('https://api.jup.ag/swap/v2', ORDER_PARAMS, { account: REFERRAL, feeBps: 50 }),
    );
    expect(withReferral.searchParams.get('referralAccount')).toBe(REFERRAL);
    expect(withReferral.searchParams.get('referralFee')).toBe('50');
  });

  it('sends excludeRouters as one comma-separated param, and omits it when empty', () => {
    const excluded = new URL(
      buildOrderUrl('https://api.jup.ag/swap/v2', {
        ...ORDER_PARAMS,
        excludeRouters: ['jupiterz', 'dflow'],
      }),
    );
    expect(excluded.searchParams.getAll('excludeRouters')).toEqual(['jupiterz,dflow']);

    for (const excludeRouters of [undefined, []]) {
      const url = new URL(
        buildOrderUrl('https://api.jup.ag/swap/v2', { ...ORDER_PARAMS, excludeRouters }),
      );
      expect(url.searchParams.has('excludeRouters')).toBe(false);
    }
  });
});

describe('createJupiterClient', () => {
  it('rejects a missing api key, bad referral, bad baseUrl and bad timeout', () => {
    const fetchMock = vi.fn<typeof fetch>();
    expect(() => createJupiterClient({ apiKey: ' ', fetch: fetchMock })).toThrow(
      JupiterValidationError,
    );
    expect(() =>
      createJupiterClient({ apiKey: API_KEY, referral: { account: REFERRAL, feeBps: 49 } }),
    ).toThrow(/referral.feeBps/);
    expect(() =>
      createJupiterClient({ apiKey: API_KEY, referral: { account: REFERRAL, feeBps: 256 } }),
    ).toThrow(/referral.feeBps/);
    expect(() =>
      createJupiterClient({ apiKey: API_KEY, referral: { account: REFERRAL, feeBps: 50.5 } }),
    ).toThrow(/referral.feeBps/);
    expect(() =>
      createJupiterClient({ apiKey: API_KEY, referral: { account: 'not-an-address', feeBps: 50 } }),
    ).toThrow(/referral.account/);
    expect(() => createJupiterClient({ apiKey: API_KEY, baseUrl: 'api.jup.ag' })).toThrow(
      /baseUrl/,
    );
    expect(() => createJupiterClient({ apiKey: API_KEY, timeoutMs: 0 })).toThrow(/timeoutMs/);
  });

  it('sends no x-api-key header when no api key is set (keyless access)', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(orderBody()));
    await createJupiterClient({ fetch: fetchMock }).getOrder(ORDER_PARAMS);
    const headers = new Headers(fetchMock.mock.calls[0]?.[1]?.headers);
    expect(headers.has('x-api-key')).toBe(false);
    expect(headers.get('accept')).toBe('application/json');
  });

  it('accepts referral fee bounds 50 and 255', () => {
    expect(() =>
      createJupiterClient({ apiKey: API_KEY, referral: { account: REFERRAL, feeBps: 50 } }),
    ).not.toThrow();
    expect(() =>
      createJupiterClient({ apiKey: API_KEY, referral: { account: REFERRAL, feeBps: 255 } }),
    ).not.toThrow();
  });

  it('defaults to the Swap V2 base URL', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(orderBody()));
    await createJupiterClient({ apiKey: API_KEY, fetch: fetchMock }).getOrder(ORDER_PARAMS);
    expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(
      /^https:\/\/api\.jup\.ag\/swap\/v2\/order\?/,
    );
  });
});

describe('getOrder', () => {
  it('sends GET /order with the api key header and query params', async () => {
    const { client, call } = setup(jsonResponse(orderBody()));
    await client.getOrder({ ...ORDER_PARAMS, slippageBps: 0 });

    const { url, init } = call();
    expect(init.method).toBe('GET');
    expect(url.pathname).toBe('/swap/v2/order');
    expect(url.searchParams.get('amount')).toBe('25000000');
    expect(url.searchParams.get('taker')).toBe(TAKER);
    expect(url.searchParams.get('slippageBps')).toBe('0');
    expect(url.searchParams.has('referralAccount')).toBe(false);
    expect(url.toString()).not.toContain(API_KEY);
    expect(new Headers(init.headers).get('x-api-key')).toBe(API_KEY);
  });

  it('omits slippageBps when not given so Jupiter picks it automatically', async () => {
    const { client, call } = setup(jsonResponse(orderBody()));
    await client.getOrder(ORDER_PARAMS);
    expect(call().url.searchParams.has('slippageBps')).toBe(false);
  });

  it('sends referral params when the client has a referral config', async () => {
    const { client, call } = setup(jsonResponse(orderBody()), {
      referral: { account: REFERRAL, feeBps: 100 },
    });
    await client.getOrder(ORDER_PARAMS);
    expect(call().url.searchParams.get('referralAccount')).toBe(REFERRAL);
    expect(call().url.searchParams.get('referralFee')).toBe('100');
  });

  it('sends excludeRouters when given', async () => {
    const { client, call } = setup(jsonResponse(orderBody()));
    await client.getOrder({ ...ORDER_PARAMS, excludeRouters: ['jupiterz'] });
    expect(call().url.searchParams.get('excludeRouters')).toBe('jupiterz');
  });

  it('normalizes a buildable order', async () => {
    const { client } = setup(jsonResponse(orderBody()));
    const order = await client.getOrder(ORDER_PARAMS);
    expect(order).toMatchObject({
      requestId: 'req-1',
      transaction: 'AQAB',
      inAmount: '25000000',
      outAmount: '138000',
      router: 'metis',
      gasless: false,
      signatureFeePayer: TAKER,
      feeBps: 10,
      platformFee: { amount: '25000', feeBps: 10, feeMint: USDC },
      referralAccount: null,
      error: null,
    });
  });

  it('maps an empty transaction to null and exposes the error reason', async () => {
    const { client } = setup(
      jsonResponse(
        orderBody({
          transaction: '',
          errorCode: 1,
          errorMessage: 'Insufficient funds',
          error: 'Insufficient funds',
        }),
      ),
    );
    const order = await client.getOrder(ORDER_PARAMS);
    expect(order.transaction).toBeNull();
    expect(order.outAmount).toBe('138000');
    expect(order.error).toEqual({
      code: 1,
      reason: 'INSUFFICIENT_FUNDS',
      message: 'Insufficient funds',
    });
  });

  it('reads errorCode per router', () => {
    const metis = parseOrderResponse(orderBody({ transaction: '', errorCode: 2 }));
    const jupiterz = parseOrderResponse(
      orderBody({ transaction: '', errorCode: 2, router: 'jupiterz' }),
    );
    const gaslessMin = parseOrderResponse(orderBody({ transaction: '', errorCode: 3 }));
    expect(metis?.error?.reason).toBe('INSUFFICIENT_SOL_FOR_GAS');
    expect(jupiterz?.error?.reason).toBe('MISSING_TOKEN_ACCOUNT');
    expect(gaslessMin?.error?.reason).toBe('BELOW_GASLESS_MINIMUM');
  });

  it('treats a null transaction without errorCode as an unknown error', () => {
    const order = parseOrderResponse(orderBody({ transaction: null }));
    expect(order?.transaction).toBeNull();
    expect(order?.error).toMatchObject({ code: null, reason: 'UNKNOWN' });
  });

  it('rejects invalid params before any request', async () => {
    const { client, fetchMock } = setup(jsonResponse(orderBody()));
    const bad: Array<[Partial<JupiterOrderParams>, RegExp]> = [
      [{ inputMint: 'bad mint' }, /inputMint/],
      [{ outputMint: '0OIl'.repeat(10) }, /outputMint/],
      [{ outputMint: USDC }, /must differ from inputMint/],
      [{ taker: '' }, /taker/],
      [{ rawAmount: '0' }, /rawAmount/],
      [{ rawAmount: '-5' }, /rawAmount/],
      [{ rawAmount: '1.5' }, /rawAmount/],
      [{ rawAmount: '1e6' }, /rawAmount/],
      [{ rawAmount: '0100' }, /rawAmount/],
      [{ rawAmount: ' 100' }, /rawAmount/],
      [{ rawAmount: '18446744073709551616' }, /rawAmount/],
      [{ slippageBps: -1 }, /slippageBps/],
      [{ slippageBps: 10001 }, /slippageBps/],
      [{ slippageBps: 1.5 }, /slippageBps/],
      [{ slippageBps: Number.NaN }, /slippageBps/],
      [
        { excludeRouters: ['raydium'] as unknown as JupiterOrderParams['excludeRouters'] },
        /excludeRouters/,
      ],
      [
        { excludeRouters: ['JupiterZ'] as unknown as JupiterOrderParams['excludeRouters'] },
        /excludeRouters/,
      ],
      [
        { excludeRouters: 'jupiterz' as unknown as JupiterOrderParams['excludeRouters'] },
        /excludeRouters/,
      ],
      [{ excludeRouters: ['jupiterz', 'jupiterz'] }, /must not repeat/],
      [{ excludeRouters: ['metis', 'jupiterz', 'dflow', 'okx'] }, /at least one router/],
    ];
    for (const [override, pattern] of bad) {
      await expect(client.getOrder({ ...ORDER_PARAMS, ...override })).rejects.toThrow(pattern);
      await expect(client.getOrder({ ...ORDER_PARAMS, ...override })).rejects.toBeInstanceOf(
        JupiterValidationError,
      );
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('accepts the u64 maximum amount', async () => {
    const { client, fetchMock } = setup(jsonResponse(orderBody()));
    await client.getOrder({ ...ORDER_PARAMS, rawAmount: '18446744073709551615' });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('maps HTTP errors to UpstreamError with the upstream message but without the key', async () => {
    const { client } = setup(
      jsonResponse({ requestId: 'r', error: `bad request for key ${API_KEY}` }, 400),
    );
    const error = await client.getOrder(ORDER_PARAMS).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UpstreamError);
    expect(error).toBeInstanceOf(JupiterHttpError);
    expect(error).toMatchObject({ service: 'jupiter', status: 400 });
    expect((error as Error).message).toContain('GET /order failed with HTTP 400');
    expect((error as Error).message).not.toContain(API_KEY);
  });

  it('maps an HTTP 400 order to JupiterNoQuoteError (no router or market maker quoted)', async () => {
    const { client } = setup(
      jsonResponse({ requestId: 'r', error: 'No market maker quoted this Ondo swap' }, 400),
    );
    const error = await client.getOrder(ORDER_PARAMS).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(JupiterNoQuoteError);
    expect((error as Error).message).toContain('No market maker quoted this Ondo swap');
  });

  it('keeps other HTTP errors as plain JupiterHttpError', async () => {
    const { client } = setup(jsonResponse({ error: 'internal' }, 500));
    const error = await client.getOrder(ORDER_PARAMS).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(JupiterHttpError);
    expect(error).not.toBeInstanceOf(JupiterNoQuoteError);
  });

  it('maps network failures to UpstreamError with a null status', async () => {
    const { client } = setup(() => Promise.reject(new TypeError('fetch failed')));
    const error = await client.getOrder(ORDER_PARAMS).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UpstreamError);
    expect(error).toMatchObject({ status: null });
    expect((error as Error).message).toContain('network error: fetch failed');
  });

  it('maps a timeout to UpstreamError', async () => {
    const { client } = setup(
      () => Promise.reject(new DOMException('The operation timed out.', 'TimeoutError')),
      { timeoutMs: 5000 },
    );
    await expect(client.getOrder(ORDER_PARAMS)).rejects.toThrow(/timed out after 5000 ms/);
  });

  it('throws UpstreamError on a 200 response with an unexpected body', async () => {
    const { client } = setup(jsonResponse({ hello: 'world' }));
    await expect(client.getOrder(ORDER_PARAMS)).rejects.toThrow(/unexpected body/);
    const { client: htmlClient } = setup(new Response('<html>', { status: 200 }));
    await expect(htmlClient.getOrder(ORDER_PARAMS)).rejects.toThrow(/non-JSON body/);
  });
});

describe('isGaslessOrder', () => {
  it('is true when someone other than the taker pays the signature fee', () => {
    const sponsored = parseOrderResponse(
      orderBody({ gasless: true, signatureFeePayer: GAS_SPONSOR, feeBps: 17 }),
    );
    expect(sponsored && isGaslessOrder(sponsored, TAKER)).toBe(true);
  });

  it('is false when the taker pays', () => {
    const order = parseOrderResponse(orderBody());
    expect(order && isGaslessOrder(order, TAKER)).toBe(false);
  });

  it('falls back to the gasless flag when signatureFeePayer is missing', () => {
    expect(isGaslessOrder({ signatureFeePayer: null, gasless: true }, TAKER)).toBe(true);
    expect(isGaslessOrder({ signatureFeePayer: null, gasless: false }, TAKER)).toBe(false);
  });
});

describe('execute', () => {
  const EXECUTE_PARAMS = { signedTransaction: 'AQABAgM=', requestId: 'req-1' };

  it('POSTs the signed transaction and requestId as JSON with the api key header', async () => {
    const { client, call } = setup(
      jsonResponse({ status: 'Success', signature: 'sig1', code: 0, slot: '123' }),
    );
    await client.execute(EXECUTE_PARAMS);
    const { url, init } = call();
    expect(url.toString()).toBe('https://api.jup.ag/swap/v2/execute');
    expect(init.method).toBe('POST');
    const headers = new Headers(init.headers);
    expect(headers.get('x-api-key')).toBe(API_KEY);
    expect(headers.get('content-type')).toBe('application/json');
    expect(JSON.parse(String(init.body))).toEqual(EXECUTE_PARAMS);
  });

  it('returns a success result', async () => {
    const { client } = setup(
      jsonResponse({
        status: 'Success',
        signature: 'sig1',
        code: 0,
        slot: '123',
        totalInputAmount: '25000000',
        totalOutputAmount: '137900',
        inputAmountResult: '24975000',
        outputAmountResult: '137900',
      }),
    );
    await expect(client.execute(EXECUTE_PARAMS)).resolves.toEqual({
      ok: true,
      status: 'Success',
      signature: 'sig1',
      slot: '123',
      totalInputAmount: '25000000',
      totalOutputAmount: '137900',
      inputAmountResult: '24975000',
      outputAmountResult: '137900',
    });
  });

  it('returns a failure result (not a throw) for a Failed status', async () => {
    const { client } = setup(
      jsonResponse({ status: 'Failed', signature: 'sig2', code: -1000, error: 'Failed to land' }),
    );
    await expect(client.execute(EXECUTE_PARAMS)).resolves.toEqual({
      ok: false,
      status: 'Failed',
      code: -1000,
      message: 'Failed to land',
      signature: 'sig2',
    });
  });

  it('describes the code when the failure has no error text', async () => {
    const { client } = setup(jsonResponse({ status: 'Failed', code: -2003 }));
    await expect(client.execute(EXECUTE_PARAMS)).resolves.toMatchObject({
      ok: false,
      code: -2003,
      message: 'RFQ quote expired',
      signature: null,
    });
  });

  it('maps HTTP errors to UpstreamError and keeps code and signature', async () => {
    const { client } = setup(jsonResponse({ signature: 'sig3', error: 'internal error' }, 500));
    const error = await client.execute(EXECUTE_PARAMS).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UpstreamError);
    expect(error).toMatchObject({ service: 'jupiter', status: 500, signature: 'sig3' });
    expect((error as Error).message).not.toContain(API_KEY);

    const { client: badRequest } = setup(jsonResponse({ error: 'invalid tx', code: -2 }, 400));
    await expect(badRequest.execute(EXECUTE_PARAMS)).rejects.toMatchObject({
      status: 400,
      code: -2,
    });
  });

  it('validates params before any request', async () => {
    const { client, fetchMock } = setup(jsonResponse({ status: 'Success', signature: 's' }));
    await expect(client.execute({ ...EXECUTE_PARAMS, signedTransaction: '' })).rejects.toThrow(
      /signedTransaction/,
    );
    await expect(
      client.execute({ ...EXECUTE_PARAMS, signedTransaction: 'not base64!' }),
    ).rejects.toThrow(/signedTransaction/);
    await expect(client.execute({ ...EXECUTE_PARAMS, requestId: '  ' })).rejects.toThrow(
      /requestId/,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
