import { VersionedTransaction } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import type { BffResponse, RecordedRequest } from '../support/client';
import { bff, mock } from '../support/client';
import {
  PAUSED_MINT,
  RWA,
  SOL_PAYER,
  TRADER,
  UNKNOWN_MINT,
  USDC_MINT,
  XSTOCK_MINT,
  solana,
} from '../support/fixtures';
import type { ActionGetResponse } from '../support/types';

const ACTION_PATH = `/api/actions/rwa/${RWA.xstock}`;
const MAINNET = 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp';

/** The Solana Actions CORS header set (spec §5.1), required on every Actions response. */
function expectActionsHeaders(response: BffResponse): void {
  const h = response.headers;
  expect(h.get('access-control-allow-origin')).toBe('*');
  expect(h.get('access-control-allow-methods')).toMatch(/GET/);
  expect(h.get('access-control-allow-methods')).toMatch(/POST/);
  expect(h.get('access-control-allow-methods')).toMatch(/OPTIONS/);
  expect(h.get('access-control-allow-headers')).toMatch(/Content-Type/i);
  expect(h.get('access-control-expose-headers')).toMatch(/X-Action-Version/i);
  expect(h.get('x-action-version')).toBe('2.2.1');
  expect(h.get('x-blockchain-ids')).toBe(MAINNET);
}

/** Actions errors use `{ message }`, never the BFF `{ error }` body. */
function expectActionError(response: BffResponse, status: number): void {
  expect(response.status, response.text).toBe(status);
  expectActionsHeaders(response);
  expect(response.body).toEqual({ message: expect.any(String) });
  expect((response.body as { message: string }).message.length).toBeGreaterThan(0);
}

function getAction(query: string, country?: string, assetId: string = RWA.xstock) {
  return bff<ActionGetResponse>(`/api/actions/rwa/${assetId}${query}`, { country });
}

function postAction(
  query: string,
  body: unknown = { account: TRADER },
  country?: string,
  assetId: string = RWA.xstock,
) {
  return bff<{ type: string; transaction?: string; externalLink?: string; message: string }>(
    `/api/actions/rwa/${assetId}${query}`,
    { method: 'POST', body, country },
  );
}

async function orderCalls(since: number): Promise<RecordedRequest[]> {
  return (await mock.requests({ since, upstream: 'jupiter' })).filter((c) => c.path === '/order');
}

describe('GET /actions.json', () => {
  it('maps /rwa/* to the Actions API, with CORS headers and an hour of caching', async () => {
    const response = await bff<{ rules: { pathPattern: string; apiPath: string }[] }>(
      '/actions.json',
    );
    expect(response.status).toBe(200);
    expectActionsHeaders(response);
    expect(response.headers.get('cache-control')).toBe('public, max-age=3600');
    expect(response.body.rules).toEqual(
      expect.arrayContaining([
        { pathPattern: '/rwa/*', apiPath: '/api/actions/rwa/*' },
        { pathPattern: '/api/actions/**', apiPath: '/api/actions/**' },
      ]),
    );
  });

  it('answers OPTIONS with 204', async () => {
    const response = await bff('/actions.json', { method: 'OPTIONS' });
    expect(response.status).toBe(204);
    expectActionsHeaders(response);
  });
});

describe('OPTIONS /api/actions/rwa/{assetId}', () => {
  it.each([undefined, 'US'])('answers 204 with CORS headers (country %s)', async (country) => {
    const response = await bff(`${ACTION_PATH}?mint=${XSTOCK_MINT}`, {
      method: 'OPTIONS',
      country,
      headers: { origin: 'https://dial.to', 'access-control-request-method': 'POST' },
    });
    expect(response.status).toBe(204);
    expect(response.text).toBe('');
    expectActionsHeaders(response);
  });
});

describe('GET /api/actions/rwa/{assetId}', () => {
  it('returns the Blink metadata with $25/$100/$500 buttons and a custom amount', async () => {
    const response = await getAction(`?mint=${XSTOCK_MINT}`);
    expect(response.status, response.text).toBe(200);
    expectActionsHeaders(response);
    expect(response.headers.get('cache-control')).toBe('no-store');

    const body = response.body;
    expect(body).toMatchObject({
      type: 'action',
      icon: expect.stringMatching(/^https:\/\//),
      title: expect.any(String),
      description: expect.any(String),
      label: expect.any(String),
    });
    expect(body.disabled ?? false).toBe(false);
    expect(body.error).toBeUndefined();

    const actions = body.links!.actions;
    expect(actions).toHaveLength(4);
    for (const [index, amount] of ['25', '100', '500'].entries()) {
      const href = new URL(actions[index]!.href, 'http://placeholder');
      expect(href.pathname).toBe(ACTION_PATH);
      expect(href.searchParams.get('mint')).toBe(XSTOCK_MINT);
      expect(href.searchParams.get('amount')).toBe(amount);
    }
    const custom = actions[3]!;
    expect(custom.href).toContain('amount={amount}');
    expect(custom.parameters).toEqual([expect.objectContaining({ name: 'amount', max: 10_000 })]);
  });

  it('answers 200 with disabled: true and the reason for a paused mint', async () => {
    const response = await getAction(`?mint=${PAUSED_MINT}`, undefined, RWA.paused);
    expect(response.status, response.text).toBe(200);
    expectActionsHeaders(response);
    expect(response.body.disabled).toBe(true);
    expect(response.body.error?.message).toMatch(/paused/i);
  });

  it.each([
    ['a missing mint', ''],
    ['an invalid mint', '?mint=not-a-mint'],
    ['a mint that is not one of the asset tokens', `?mint=${USDC_MINT}`],
  ])('answers 400 { message } for %s', async (_label, query) => {
    expectActionError(await getAction(query), 400);
  });

  it('answers 400 for an invalid asset id', async () => {
    expectActionError(await getAction(`?mint=${XSTOCK_MINT}`, undefined, 'bad id!'), 400);
  });

  it('answers 404 { message } for an unknown asset', async () => {
    expectActionError(await getAction(`?mint=${XSTOCK_MINT}`, undefined, RWA.unknown), 404);
  });

  it('maps upstream failures to 429 / 502 in the Actions error shape', async () => {
    expectActionError(await getAction(`?mint=${XSTOCK_MINT}`, undefined, RWA.rateLimited), 429);
    expectActionError(await getAction(`?mint=${XSTOCK_MINT}`, undefined, RWA.upstreamError), 502);
  });

  it('answers 451 { message } with CORS headers from the US', async () => {
    const since = await mock.mark();
    expectActionError(await getAction(`?mint=${XSTOCK_MINT}`, 'US'), 451);
    expect(await mock.requests({ since })).toEqual([]);
  });

  it.each(['DE', 'VN'])('serves requests from %s', async (country) => {
    const response = await getAction(`?mint=${XSTOCK_MINT}`, country);
    expect(response.status).toBe(200);
  });
});

describe('POST /api/actions/rwa/{assetId}', () => {
  it('returns a transaction the account alone signs when it pays its own fees', async () => {
    const since = await mock.mark();
    const response = await postAction(`?mint=${XSTOCK_MINT}&amount=25`, { account: SOL_PAYER });

    expect(response.status, response.text).toBe(200);
    expectActionsHeaders(response);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.body).toEqual({
      type: 'transaction',
      transaction: solana.selfPaidSwapTransactionBase64,
      message: expect.any(String),
    });
    const tx = VersionedTransaction.deserialize(Buffer.from(response.body.transaction!, 'base64'));
    expect(tx.message.header.numRequiredSignatures).toBe(1);
    expect(tx.message.staticAccountKeys[0]?.toBase58()).toBe(SOL_PAYER);

    const [order] = await orderCalls(since);
    expect(order?.query).toEqual({
      inputMint: USDC_MINT,
      outputMint: XSTOCK_MINT,
      amount: '25000000',
      taker: SOL_PAYER,
      excludeRouters: 'jupiterz',
    });
  });

  it('links to the app for a gasless order the wallet cannot send alone', async () => {
    const since = await mock.mark();
    const response = await postAction(`?mint=${XSTOCK_MINT}&amount=25.50`);

    expect(response.status, response.text).toBe(200);
    expectActionsHeaders(response);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.body).toEqual({
      type: 'external-link',
      externalLink: expect.any(String),
      message: 'This order is gas-free and must be completed in Reiy.',
    });
    const link = new URL(response.body.externalLink!);
    expect(link.pathname).toBe('/app');
    expect(Object.fromEntries(link.searchParams)).toEqual({
      asset: RWA.xstock,
      mint: XSTOCK_MINT,
      amount: '25.5',
    });

    // The mock answers the trader (USDC only) with the two-signer gasless transaction.
    const [order] = await orderCalls(since);
    expect(order?.query).toEqual({
      inputMint: USDC_MINT,
      outputMint: XSTOCK_MINT,
      amount: '25500000',
      taker: TRADER,
      excludeRouters: 'jupiterz',
    });
  });

  it('accepts a custom amount with up to 6 decimals', async () => {
    const since = await mock.mark();
    const response = await postAction(`?mint=${XSTOCK_MINT}&amount=123.456789`);
    expect(response.status, response.text).toBe(200);
    const [order] = await orderCalls(since);
    expect(order?.query.amount).toBe('123456789');
  });

  it('answers 422 { message } below the gasless minimum', async () => {
    expectActionError(await postAction(`?mint=${XSTOCK_MINT}&amount=5`), 422);
  });

  it('answers 403 { message } for a paused mint, without calling Jupiter', async () => {
    const since = await mock.mark();
    expectActionError(
      await postAction(`?mint=${PAUSED_MINT}&amount=25`, undefined, undefined, RWA.paused),
      403,
    );
    expect(await orderCalls(since)).toEqual([]);
  });

  it.each([
    ['amount 0', 'amount=0'],
    ['amount above 10000', 'amount=10000.000001'],
    ['amount with 7 decimals', 'amount=1.1234567'],
    ['a negative amount', 'amount=-25'],
    ['an exponent amount', 'amount=1e3'],
    ['a missing amount', ''],
  ])('answers 400 { message } for %s', async (_label, amountQuery) => {
    const since = await mock.mark();
    expectActionError(await postAction(`?mint=${XSTOCK_MINT}&${amountQuery}`), 400);
    expect(await orderCalls(since)).toEqual([]);
  });

  it('accepts exactly 10000 USDC', async () => {
    expect((await postAction(`?mint=${XSTOCK_MINT}&amount=10000`)).status).toBe(200);
  });

  it.each([
    ['an invalid account', { account: 'nope' }],
    ['a missing account', {}],
    ['a non-JSON body', '{not json'],
  ])('answers 400 { message } for %s', async (_label, body) => {
    expectActionError(await postAction(`?mint=${XSTOCK_MINT}&amount=25`, body), 400);
  });

  it('answers 400 for a mint that is not one of the asset tokens', async () => {
    expectActionError(await postAction(`?mint=${PAUSED_MINT}&amount=25`), 400);
  });

  it('answers 404 for an unknown asset', async () => {
    expectActionError(
      await postAction(`?mint=${XSTOCK_MINT}&amount=25`, undefined, undefined, RWA.unknown),
      404,
    );
  });

  it('answers 400 for an unknown mint that is not listed for the asset', async () => {
    expectActionError(await postAction(`?mint=${UNKNOWN_MINT}&amount=25`), 400);
  });

  it('answers 451 { message } with CORS headers from the US', async () => {
    const since = await mock.mark();
    expectActionError(await postAction(`?mint=${XSTOCK_MINT}&amount=25`, undefined, 'US'), 451);
    expect(await mock.requests({ since })).toEqual([]);
  });

  it('serves requests from other countries', async () => {
    expect((await postAction(`?mint=${XSTOCK_MINT}&amount=25`, undefined, 'SG')).status).toBe(200);
  });
});
