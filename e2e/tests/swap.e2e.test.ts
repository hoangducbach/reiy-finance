import { VersionedTransaction } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import type { RecordedRequest } from '../support/client';
import { bff, expectApiError, freshAddress, mock, rpcCalls } from '../support/client';
import { DUMMY_SECRETS } from '../support/env';
import {
  EMPTY_WALLET,
  LOW_SOL_WALLET,
  PAUSED_MINT,
  TRADER,
  TRADER_XSTOCK_RAW,
  UNKNOWN_MINT,
  USDC_MINT,
  XSTOCK_MINT,
  catalog,
  solana,
} from '../support/fixtures';
import type { ApiErrorBody, DataBody, SwapQuote } from '../support/types';

const FORBIDDEN_ORDER_PARAMS = ['referralAccount', 'referralFee', 'slippageBps'];

function quote(body: Record<string, unknown>, country?: string) {
  return bff<DataBody<SwapQuote>>('/api/swap/quote', { body, country });
}

function buy(amount: string, extra: Record<string, unknown> = {}) {
  return { issuer: 'xstocks', side: 'buy', rwaMint: XSTOCK_MINT, amount, taker: TRADER, ...extra };
}

function sell(amount: string, extra: Record<string, unknown> = {}) {
  return { issuer: 'xstocks', side: 'sell', rwaMint: XSTOCK_MINT, amount, taker: TRADER, ...extra };
}

async function orderCalls(since: number): Promise<RecordedRequest[]> {
  return (await mock.requests({ since, upstream: 'jupiter' })).filter((c) => c.path === '/order');
}

/** Decision A (spec §4.2): automatic mode only, so gasless stays available. */
function expectAutomaticModeOrder(call: RecordedRequest | undefined): void {
  expect(call).toBeDefined();
  for (const name of FORBIDDEN_ORDER_PARAMS) expect(call!.query).not.toHaveProperty(name);
  // The in-app flow goes through /execute, which adds co-signers, so every router may compete.
  expect(call!.query).not.toHaveProperty('excludeRouters');
  expect(call!.headers['x-api-key']).toBe(DUMMY_SECRETS.jupiter);
}

describe('POST /api/swap/quote', () => {
  it('buy: USDC → RWA with the amount in raw USDC units and a gasless transaction', async () => {
    const since = await mock.mark();
    const response = await quote(buy('25'));

    expect(response.status, response.text).toBe(200);
    expect(response.headers.get('cache-control')).toMatch(/no-store/);
    const data = response.body.data;
    expect(data).toMatchObject({
      requestId: expect.any(String),
      transaction: solana.swapTransactionBase64,
      inAmount: '25000000',
      outAmount: expect.stringMatching(/^\d+$/),
      gasless: true,
      router: 'metis',
      feeBps: 10,
      safety: { mint: XSTOCK_MINT, canTrade: true, isToken2022: true },
    });
    expect('expireAt' in data).toBe(true);
    expect(() =>
      VersionedTransaction.deserialize(Buffer.from(data.transaction, 'base64')),
    ).not.toThrow();

    const [order] = await orderCalls(since);
    expectAutomaticModeOrder(order);
    expect(order!.query).toEqual({
      inputMint: USDC_MINT,
      outputMint: XSTOCK_MINT,
      amount: '25000000',
      taker: TRADER,
    });
    // Safety guard ran on the RWA mint first.
    const requests = await mock.requests({ since });
    const reads = rpcCalls(requests, 'getAccountInfo');
    expect(reads.map((r) => (r.body as { params: unknown[] }).params[0])).toContain(XSTOCK_MINT);
    // One USDC balance read; a gasless order needs no SOL read.
    const balanceReads = rpcCalls(requests, 'getTokenAccountsByOwner');
    expect(balanceReads).toHaveLength(1);
    expect((balanceReads[0]!.body as { params: unknown[] }).params).toMatchObject([
      TRADER,
      { mint: USDC_MINT },
      { encoding: 'jsonParsed' },
    ]);
    expect(rpcCalls(requests, 'getBalance')).toEqual([]);
  });

  it('buy: a wallet without USDC is 422 INSUFFICIENT_FUNDS and Jupiter is not called', async () => {
    const since = await mock.mark();
    const response = await quote(buy('20', { taker: EMPTY_WALLET }));
    expectApiError(response, 422, 'ORDER_NOT_BUILDABLE');
    expect((response.body as unknown as ApiErrorBody).error.details).toEqual({
      reason: 'INSUFFICIENT_FUNDS',
      code: null,
      mint: USDC_MINT,
      needRaw: '20000000',
      haveRaw: '0',
    });
    expect(response.text).not.toContain('"transaction"');
    expect(await orderCalls(since)).toEqual([]);
  });

  it('buy: more than the wallet holds is 422 INSUFFICIENT_FUNDS with both amounts', async () => {
    const since = await mock.mark();
    const response = await quote(buy('50.000001', { taker: LOW_SOL_WALLET }));
    expectApiError(response, 422, 'ORDER_NOT_BUILDABLE');
    expect((response.body as unknown as ApiErrorBody).error.details).toMatchObject({
      reason: 'INSUFFICIENT_FUNDS',
      needRaw: '50000001',
      haveRaw: '50000000',
    });
    expect(await orderCalls(since)).toEqual([]);
  });

  it('buy: a self-paid order for a wallet under 0.005 SOL is 422 INSUFFICIENT_SOL_FOR_GAS', async () => {
    const since = await mock.mark();
    const response = await quote(buy('25', { taker: LOW_SOL_WALLET }));
    expectApiError(response, 422, 'ORDER_NOT_BUILDABLE');
    expect((response.body as unknown as ApiErrorBody).error.details).toEqual({
      reason: 'INSUFFICIENT_SOL_FOR_GAS',
      code: null,
      needLamports: '5000000',
      haveLamports: '1000000',
    });
    expect(response.text).not.toContain('"transaction"');
    expect(await orderCalls(since)).toHaveLength(1);
    const solReads = rpcCalls(await mock.requests({ since }), 'getBalance');
    expect(solReads).toHaveLength(1);
    expect((solReads[0]!.body as { params: unknown[] }).params[0]).toBe(LOW_SOL_WALLET);
  });

  it('buy: converts fractional USDC exactly', async () => {
    const since = await mock.mark();
    const response = await quote(buy('12.345678'));
    expect(response.status, response.text).toBe(200);
    const [order] = await orderCalls(since);
    expect(order?.query.amount).toBe('12345678');
  });

  it('buy: issuer ondo still routes through USDC', async () => {
    const since = await mock.mark();
    const response = await quote(buy('50', { issuer: 'ondo' }));
    expect(response.status, response.text).toBe(200);
    const [order] = await orderCalls(since);
    expect(order?.query).toMatchObject({ inputMint: USDC_MINT, outputMint: XSTOCK_MINT });
  });

  it('buy: accepts the CoinGecko issuer id ondo-tokenized-assets and routes through USDC', async () => {
    const since = await mock.mark();
    const response = await quote(buy('50', { issuer: 'ondo-tokenized-assets' }));
    expect(response.status, response.text).toBe(200);
    const [order] = await orderCalls(since);
    expect(order?.query).toMatchObject({ inputMint: USDC_MINT, outputMint: XSTOCK_MINT });
  });

  it('buy: accepts issuers without their own rule (backpack-securities-ecosystem)', async () => {
    const since = await mock.mark();
    const response = await quote(buy('25', { issuer: 'backpack-securities-ecosystem' }));
    expect(response.status, response.text).toBe(200);
    const [order] = await orderCalls(since);
    expect(order?.query.amount).toBe('25000000');
  });

  it('sell: RWA → USDC with the raw amount from the ATA balance and the multiplier', async () => {
    const since = await mock.mark();
    const response = await quote(sell('1.5'));

    expect(response.status, response.text).toBe(200);
    expect(response.body.data).toMatchObject({ inAmount: '150000000', gasless: true });
    const [order] = await orderCalls(since);
    expectAutomaticModeOrder(order);
    expect(order!.query).toEqual({
      inputMint: XSTOCK_MINT,
      outputMint: USDC_MINT,
      amount: '150000000',
      taker: TRADER,
    });
    const balanceReads = rpcCalls(await mock.requests({ since }), 'getTokenAccountsByOwner');
    expect(balanceReads).toHaveLength(1);
    expect((balanceReads[0]!.body as { params: unknown[] }).params).toMatchObject([
      TRADER,
      { mint: XSTOCK_MINT },
      { encoding: 'jsonParsed' },
    ]);
  });

  it('sell: an amount above the balance is capped at the raw balance', async () => {
    const since = await mock.mark();
    const response = await quote(sell('1000'));
    expect(response.status, response.text).toBe(200);
    expect(response.body.data.inAmount).toBe(TRADER_XSTOCK_RAW);
    const [order] = await orderCalls(since);
    expect(order?.query.amount).toBe(TRADER_XSTOCK_RAW);
  });

  it('sell: a wallet without the token is 422 INSUFFICIENT_FUNDS and Jupiter is not called', async () => {
    const since = await mock.mark();
    const response = await quote(sell('1', { taker: EMPTY_WALLET }));
    expectApiError(response, 422, 'ORDER_NOT_BUILDABLE');
    expect((response.body as unknown as ApiErrorBody).error.details).toEqual({
      reason: 'INSUFFICIENT_FUNDS',
      code: null,
      mint: XSTOCK_MINT,
      needRaw: null,
      haveRaw: '0',
    });
    expect(await orderCalls(since)).toEqual([]);
  });

  it('sell: more decimals than the mint has is 400', async () => {
    expectApiError(await quote(sell('0.123456789')), 400, 'BAD_REQUEST');
  });

  it('a paused mint is 409 TRADE_BLOCKED and Jupiter is not called', async () => {
    const since = await mock.mark();
    const response = await quote(buy('25', { rwaMint: PAUSED_MINT }));
    expectApiError(response, 409, 'TRADE_BLOCKED');
    expect((response.body as unknown as ApiErrorBody).error.details).toMatchObject({
      blockReason: 'MINT_PAUSED_BY_ISSUER',
    });
    expect(await orderCalls(since)).toEqual([]);
  });

  it('below the gasless minimum is 422 ORDER_NOT_BUILDABLE with reason and code', async () => {
    const since = await mock.mark();
    const response = await quote(buy('5'));
    expectApiError(response, 422, 'ORDER_NOT_BUILDABLE');
    expect((response.body as unknown as ApiErrorBody).error.details).toEqual({
      reason: 'BELOW_GASLESS_MINIMUM',
      code: 3,
    });
    expect(response.text).not.toContain('"transaction"');
    const [order] = await orderCalls(since);
    expect(order?.query.amount).toBe('5000000');
    expect(BigInt('5000000') < BigInt(catalog.jupiter.usdcGaslessMinimumRaw)).toBe(true);
  });

  it('an unknown mint account is 404 NOT_FOUND', async () => {
    expectApiError(await quote(buy('25', { rwaMint: UNKNOWN_MINT })), 404, 'NOT_FOUND');
  });

  it.each([
    ['an invalid taker', buy('25', { taker: 'not-a-wallet' })],
    ['an invalid mint', buy('25', { rwaMint: 'xyz' })],
    ['the USDC mint as rwaMint', buy('25', { rwaMint: USDC_MINT })],
    ['a malformed issuer', buy('25', { issuer: 'Acme Corp' })],
    ['an unknown side', buy('25', { side: 'short' })],
    ['a zero amount', buy('0')],
    ['a negative amount', buy('-5')],
    ['an exponent amount', buy('1e3')],
    ['a numeric amount', buy('25', { amount: 25 })],
    ['more than 6 USDC decimals', buy('1.1234567')],
    ['a missing taker', { issuer: 'xstocks', side: 'buy', rwaMint: XSTOCK_MINT, amount: '25' }],
  ])('rejects %s with 400 before calling Jupiter', async (_label, body) => {
    const since = await mock.mark();
    expectApiError(await quote(body), 400, 'BAD_REQUEST');
    expect(await orderCalls(since)).toEqual([]);
  });

  it('rejects a non-JSON body with 400', async () => {
    expectApiError(
      await bff('/api/swap/quote', {
        method: 'POST',
        body: '{not json',
        headers: { 'content-type': 'application/json' },
      }),
      400,
      'BAD_REQUEST',
    );
  });
});

describe('POST /api/swap/execute', () => {
  function execute(requestId: string, taker: string, country?: string) {
    return bff<DataBody<Record<string, unknown>>>('/api/swap/execute', {
      body: { signedTransaction: solana.swapTransactionBase64, requestId, taker },
      country,
    });
  }

  async function walletUpstreamCalls(since: number, wallet: string) {
    return (await mock.requests({ since, upstream: 'coingecko' })).filter((c) =>
      c.path.startsWith(`/onchain/wallets/${wallet}/`),
    );
  }

  /** Fills the BFF cache for both wallet endpoints and checks the second read is cached. */
  async function warmWalletCache(wallet: string, since: number): Promise<void> {
    for (const kind of ['balances', 'pnl']) {
      expect((await bff(`/api/rwa/wallets/${wallet}/${kind}`)).status).toBe(200);
      expect((await bff(`/api/rwa/wallets/${wallet}/${kind}`)).status).toBe(200);
    }
    expect(await walletUpstreamCalls(since, wallet)).toHaveLength(2);
  }

  it('Success: forwards to Jupiter and invalidates the taker wallet cache', async () => {
    const wallet = freshAddress();
    const since = await mock.mark();
    await warmWalletCache(wallet, since);

    const response = await execute('e2e-order-success', wallet);
    expect(response.status, response.text).toBe(200);
    expect(response.headers.get('cache-control')).toMatch(/no-store/);
    expect(response.body.data).toMatchObject({
      status: 'Success',
      signature: solana.executeSignature,
    });

    const [executeCall] = (await mock.requests({ since, upstream: 'jupiter' })).filter(
      (c) => c.path === '/execute',
    );
    expect(executeCall?.body).toEqual({
      signedTransaction: solana.swapTransactionBase64,
      requestId: 'e2e-order-success',
    });

    // Both cache keys were deleted: the next reads go upstream again.
    expect((await bff(`/api/rwa/wallets/${wallet}/balances`)).status).toBe(200);
    expect((await bff(`/api/rwa/wallets/${wallet}/pnl`)).status).toBe(200);
    const calls = await walletUpstreamCalls(since, wallet);
    expect(calls.map((c) => c.path.split('/').pop())).toEqual([
      'balances',
      'pnl',
      'balances',
      'pnl',
    ]);
    for (const call of calls) expect(call.query.networks).toBe('solana');
  });

  it('Failed: returns 200 with the failure and keeps the wallet cache', async () => {
    const wallet = freshAddress();
    const since = await mock.mark();
    await warmWalletCache(wallet, since);

    const response = await execute(`${catalog.jupiter.failingRequestIdPrefix}expired`, wallet);
    expect(response.status, response.text).toBe(200);
    expect(response.body.data).toEqual({
      status: 'Failed',
      code: -1005,
      message: expect.any(String),
      signature: solana.executeSignature,
    });

    expect((await bff(`/api/rwa/wallets/${wallet}/balances`)).status).toBe(200);
    expect((await bff(`/api/rwa/wallets/${wallet}/pnl`)).status).toBe(200);
    expect(await walletUpstreamCalls(since, wallet)).toHaveLength(2);
  });

  it.each([
    [
      'a non-base64 transaction',
      { signedTransaction: 'not base64!', requestId: 'x', taker: TRADER },
    ],
    [
      'an empty requestId',
      { signedTransaction: solana.swapTransactionBase64, requestId: '', taker: TRADER },
    ],
    [
      'an invalid taker',
      { signedTransaction: solana.swapTransactionBase64, requestId: 'x', taker: 'nope' },
    ],
    ['a missing taker', { signedTransaction: solana.swapTransactionBase64, requestId: 'x' }],
  ])('rejects %s with 400 before calling Jupiter', async (_label, body) => {
    const since = await mock.mark();
    expectApiError(await bff('/api/swap/execute', { body }), 400, 'BAD_REQUEST');
    expect(await mock.requests({ since, upstream: 'jupiter' })).toEqual([]);
  });
});

describe('geofencing of /api/swap/*', () => {
  it.each(['US', 'us'])(
    'answers 451 GEO_BLOCKED to %s without calling any upstream',
    async (country) => {
      const since = await mock.mark();
      const quoteResponse = await quote(buy('25'), country);
      expectApiError(quoteResponse, 451, 'GEO_BLOCKED');

      const executeResponse = await bff('/api/swap/execute', {
        body: { signedTransaction: solana.swapTransactionBase64, requestId: 'geo', taker: TRADER },
        country,
      });
      expectApiError(executeResponse, 451, 'GEO_BLOCKED');
      expect(await mock.requests({ since })).toEqual([]);
    },
  );

  it.each(['VN', 'DE', 'SG'])('serves requests from %s', async (country) => {
    const response = await quote(buy('25'), country);
    expect(response.status, response.text).toBe(200);
  });

  it('does not geofence market data', async () => {
    const response = await bff('/api/rwa/issuers', { country: 'US' });
    expect(response.status).toBe(200);
  });
});

describe('Jupiter request audit (whole run so far)', () => {
  it('never sent referralAccount, referralFee or slippageBps to /order', async () => {
    expect((await quote(sell('0.5'))).status).toBe(200);
    const orders = (await mock.requests({ upstream: 'jupiter' })).filter(
      (c) => c.path === '/order',
    );
    expect(orders.length).toBeGreaterThan(0);
    for (const order of orders) expectAutomaticModeOrder(order);
  });
});
