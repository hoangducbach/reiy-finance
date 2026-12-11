import type { RwaDetail } from '@reiy/coingecko';
import { SOLANA_USDC_MINT, UpstreamError } from '@reiy/core';
import type { TokenSafetyReport } from '@reiy/core';
import { JupiterHttpError, JupiterNoQuoteError } from '@reiy/jupiter';
import type { JupiterOrder } from '@reiy/jupiter';
import { inspectRwaMintSafety } from '@reiy/solana';
import type * as SolanaModule from '@reiy/solana';
import type { MintAccountReader } from '@reiy/solana';
import type { ActionGetResponse, ActionPostResponse, LinkedAction } from '@solana/actions';
import {
  PublicKey,
  SystemProgram,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { withActionErrorHandling } from './http';
import { getRwaAction, postRwaAction } from './rwa';
import type { ActionsDeps } from './rwa';
import { expectActionHeaders } from './test-support';

vi.mock('@reiy/solana', async (importOriginal) => {
  const actual = await importOriginal<typeof SolanaModule>();
  return { ...actual, inspectRwaMintSafety: vi.fn() };
});

const inspectMock = vi.mocked(inspectRwaMintSafety);

function pubkey(seed: number): PublicKey {
  return new PublicKey(new Uint8Array(32).fill(seed));
}

function key(seed: number): string {
  return pubkey(seed).toBase58();
}

const ORIGIN = 'https://reiy.test';
const ASSET_ID = 'nvidia';
const MINT = key(1);
const OTHER_MINT = key(2);
const ACCOUNT_KEY = pubkey(3);
const ACCOUNT = ACCOUNT_KEY.toBase58();
const SPONSOR_KEY = pubkey(4);
const SPONSOR = SPONSOR_KEY.toBase58();
const NOW = 1_800_000_000_000;

/** Serialized unsigned v0 transaction whose required signers are `signers`, fee payer first. */
function unsignedTx(...signers: PublicKey[]): string {
  const [payerKey = ACCOUNT_KEY] = signers;
  const message = new TransactionMessage({
    payerKey,
    recentBlockhash: key(9),
    instructions: signers.map((from) =>
      SystemProgram.transfer({ fromPubkey: from, toPubkey: pubkey(8), lamports: 1 }),
    ),
  }).compileToV0Message();
  return Buffer.from(new VersionedTransaction(message).serialize()).toString('base64');
}

const DETAIL: RwaDetail = {
  id: ASSET_ID,
  asset_type: 'stock',
  image: {
    large: 'https://img.test/large.png',
    small: 'https://img.test/small.png',
    thumb: 'https://img.test/thumb.png',
  },
  last_updated: '2026-12-01T00:00:00Z',
  name: 'NVIDIA',
  symbol: 'nvda',
  web_slug: 'nvidia',
  tokens: [
    { id: 'nvidia-eth', symbol: 'NVDAe', platforms: { ethereum: '0xabc' } },
    {
      id: 'nvidia-xstock',
      name: 'NVIDIA xStock',
      symbol: 'NVDAx',
      issuer_details: { id: 'xstocks', name: 'xStocks' },
      platforms: { solana: { contract_address: MINT } },
    },
  ],
};

function safety(overrides: Partial<TokenSafetyReport> = {}): TokenSafetyReport {
  return {
    mint: MINT,
    isToken2022: true,
    decimals: 8,
    isPaused: false,
    inMultiplierTransitionWindow: false,
    activeMultiplier: 1,
    permanentDelegate: null,
    transferHookProgramId: null,
    canTrade: true,
    ...overrides,
  };
}

/** The taker pays its own fees: the only signer is the account. */
const TAKER_TX = unsignedTx(ACCOUNT_KEY);
/** Jupiter automatic gasless: the sponsor pays the fee and co-signs at /execute. */
const SPONSORED_TX = unsignedTx(SPONSOR_KEY, ACCOUNT_KEY);

function order(overrides: Partial<JupiterOrder> = {}): JupiterOrder {
  return {
    requestId: 'req-1',
    inputMint: SOLANA_USDC_MINT,
    outputMint: MINT,
    inAmount: '25000000',
    outAmount: '13000000',
    otherAmountThreshold: null,
    slippageBps: null,
    priceImpact: null,
    router: 'metis',
    mode: 'ultra',
    taker: ACCOUNT,
    transaction: TAKER_TX,
    transactionVersion: 0,
    lastValidBlockHeight: null,
    expireAt: null,
    gasless: false,
    signatureFeePayer: null,
    signatureFeeLamports: null,
    prioritizationFeePayer: null,
    prioritizationFeeLamports: null,
    rentFeePayer: null,
    rentFeeLamports: null,
    feeBps: 10,
    feeMint: SOLANA_USDC_MINT,
    platformFee: null,
    referralAccount: null,
    error: null,
    ...overrides,
  };
}

function makeDeps() {
  const rwaDetail = vi.fn<ActionsDeps['coingecko']['rwaDetail']>(async () => DETAIL);
  const getOrder = vi.fn<ActionsDeps['jupiter']['getOrder']>(async () => order());
  const getAccountInfo = vi.fn<MintAccountReader['getAccountInfo']>();
  const now = () => NOW;
  const deps: ActionsDeps = {
    coingecko: { rwaDetail },
    jupiter: { getOrder },
    solana: { getAccountInfo },
    now,
  };
  return { deps, rwaDetail, getOrder };
}

const GET = withActionErrorHandling(getRwaAction);
const POST = withActionErrorHandling(postRwaAction);

function actionUrl(query: Record<string, string>, assetId = ASSET_ID): string {
  const search = new URLSearchParams(query).toString();
  return `${ORIGIN}/api/actions/rwa/${assetId}${search ? `?${search}` : ''}`;
}

function getRequest(query: Record<string, string> = { mint: MINT }): Request {
  return new Request(actionUrl(query));
}

function postRequest(
  query: Record<string, string> = { mint: MINT, amount: '25' },
  body: unknown = { account: ACCOUNT },
): Request {
  return new Request(actionUrl(query), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function expectActionError(
  response: Response,
  status: number,
  message: string | RegExp,
): Promise<void> {
  expect(response.status).toBe(status);
  expectActionHeaders(response);
  const body = (await response.json()) as Record<string, unknown>;
  expect(Object.keys(body)).toEqual(['message']);
  expect(body.message).toMatch(message);
}

beforeEach(() => {
  inspectMock.mockReset();
  inspectMock.mockResolvedValue(safety());
});

describe('GET /api/actions/rwa/{assetId}', () => {
  it('returns Blink metadata with preset and custom USDC buy links', async () => {
    const { deps, rwaDetail } = makeDeps();
    const response = await GET(getRequest(), { assetId: ASSET_ID }, deps);

    expect(response.status).toBe(200);
    expectActionHeaders(response);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(rwaDetail).toHaveBeenCalledWith(ASSET_ID);
    expect(inspectMock).toHaveBeenCalledWith(deps.solana, MINT, deps.now);

    const body = (await response.json()) as ActionGetResponse;
    const base = `${ORIGIN}/api/actions/rwa/${ASSET_ID}?mint=${MINT}`;
    const custom: LinkedAction = {
      type: 'transaction',
      label: 'Buy NVDAx',
      href: `${base}&amount={amount}`,
      parameters: [
        {
          type: 'number',
          name: 'amount',
          label: 'Amount in USDC',
          required: true,
          max: 10_000,
          pattern: '^\\d+(\\.\\d{1,6})?$',
          patternDescription: 'A USDC amount above 0 and up to 10000, with at most 6 decimals',
        },
      ],
    };
    expect(body).toEqual({
      type: 'action',
      icon: 'https://img.test/large.png',
      title: 'NVIDIA xStock (NVDAx)',
      description:
        'Buy NVDAx, tokenized NVIDIA, with USDC on Solana. Issued by xStocks. Not available to US persons.',
      label: 'Buy NVDAx',
      links: {
        actions: [
          { type: 'transaction', label: 'Buy $25', href: `${base}&amount=25` },
          { type: 'transaction', label: 'Buy $100', href: `${base}&amount=100` },
          { type: 'transaction', label: 'Buy $500', href: `${base}&amount=500` },
          custom,
        ],
      },
    });
    expect(body.disabled).toBeUndefined();
    expect(body.error).toBeUndefined();
  });

  it('builds absolute links from the request origin', async () => {
    const { deps } = makeDeps();
    const request = new Request(`http://localhost:3000/api/actions/rwa/${ASSET_ID}?mint=${MINT}`);
    const body = (await (await GET(request, { assetId: ASSET_ID }, deps)).json()) as {
      links: { actions: LinkedAction[] };
    };
    for (const action of body.links.actions) {
      expect(action.href.startsWith('http://localhost:3000/api/actions/rwa/nvidia?mint=')).toBe(
        true,
      );
    }
  });

  it('falls back to the RWA symbol and drops the issuer sentence when they are missing', async () => {
    const { deps, rwaDetail } = makeDeps();
    rwaDetail.mockResolvedValue({
      ...DETAIL,
      image: { small: 'https://img.test/small.png' },
      tokens: [{ platforms: { solana: MINT } }],
    });
    const body = (await (
      await GET(getRequest(), { assetId: ASSET_ID }, deps)
    ).json()) as ActionGetResponse;
    expect(body.icon).toBe('https://img.test/small.png');
    expect(body.title).toBe('NVIDIA (NVDA)');
    expect(body.description).toBe(
      'Buy NVDA, tokenized NVIDIA, with USDC on Solana. Not available to US persons.',
    );
  });

  it('shows the token symbol like the feed does, whatever case CoinGecko sends', async () => {
    const { deps, rwaDetail } = makeDeps();
    const xstock = DETAIL.tokens![1]!;
    rwaDetail.mockResolvedValue({ ...DETAIL, tokens: [{ ...xstock, symbol: 'nvdax' }] });
    const body = (await (
      await GET(getRequest(), { assetId: ASSET_ID }, deps)
    ).json()) as ActionGetResponse;
    expect(body.title).toBe('NVIDIA xStock (NVDAx)');
    expect(body.label).toBe('Buy NVDAx');
  });

  it('rejects a mint that is not a Solana token of the asset with 400', async () => {
    const { deps } = makeDeps();
    const response = await GET(getRequest({ mint: OTHER_MINT }), { assetId: ASSET_ID }, deps);
    await expectActionError(response, 400, /is not a Solana token of nvidia/);
    expect(inspectMock).not.toHaveBeenCalled();
  });

  it('rejects the USDC mint itself (not a token of the asset)', async () => {
    const { deps } = makeDeps();
    const response = await GET(getRequest({ mint: SOLANA_USDC_MINT }), { assetId: ASSET_ID }, deps);
    await expectActionError(response, 400, /is not a Solana token/);
  });

  it.each([
    [{}, /Missing mint/],
    [{ mint: 'not-a-mint' }, /mint/i],
    [{ mint: '1111111111111111111111111111111111111111111' }, /mint/i],
  ])('rejects query %o with 400 before any upstream call', async (query, message) => {
    const { deps, rwaDetail } = makeDeps();
    const response = await GET(getRequest(query), { assetId: ASSET_ID }, deps);
    await expectActionError(response, 400, message);
    expect(rwaDetail).not.toHaveBeenCalled();
  });

  it('rejects an invalid asset id with 400', async () => {
    const { deps, rwaDetail } = makeDeps();
    const response = await GET(getRequest(), { assetId: '../secrets' }, deps);
    await expectActionError(response, 400, /Invalid asset id/);
    expect(rwaDetail).not.toHaveBeenCalled();
  });

  it('returns disabled metadata with the reason when the issuer paused the mint', async () => {
    inspectMock.mockResolvedValue(
      safety({ isPaused: true, canTrade: false, blockReason: 'MINT_PAUSED_BY_ISSUER' }),
    );
    const { deps } = makeDeps();
    const response = await GET(getRequest(), { assetId: ASSET_ID }, deps);
    expect(response.status).toBe(200);
    expectActionHeaders(response);
    const body = (await response.json()) as ActionGetResponse;
    expect(body.disabled).toBe(true);
    expect(body.error).toEqual({ message: 'Trading is paused by the issuer of this token.' });
    expect(body.links?.actions).toHaveLength(4);
  });

  it('returns disabled metadata inside a multiplier transition window', async () => {
    inspectMock.mockResolvedValue(
      safety({
        inMultiplierTransitionWindow: true,
        canTrade: false,
        blockReason: 'MULTIPLIER_TRANSITION_WINDOW',
      }),
    );
    const { deps } = makeDeps();
    const body = (await (
      await GET(getRequest(), { assetId: ASSET_ID }, deps)
    ).json()) as ActionGetResponse;
    expect(body.disabled).toBe(true);
    expect(body.error?.message).toMatch(/multiplier change/);
  });

  it('maps an unknown asset (CoinGecko 404) to 404', async () => {
    const { deps, rwaDetail } = makeDeps();
    rwaDetail.mockRejectedValue(new UpstreamError('coingecko', 404, 'not found'));
    const response = await GET(getRequest(), { assetId: ASSET_ID }, deps);
    await expectActionError(response, 404, 'Unknown RWA asset: nvidia');
  });

  it('maps upstream failures to the Actions error shape with CORS headers', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { deps, rwaDetail } = makeDeps();
    rwaDetail.mockRejectedValue(new UpstreamError('coingecko', 500, 'boom'));
    await expectActionError(
      await GET(getRequest(), { assetId: ASSET_ID }, deps),
      502,
      'coingecko request failed',
    );

    rwaDetail.mockResolvedValue(DETAIL);
    inspectMock.mockRejectedValue(new UpstreamError('solana-rpc', null, 'down'));
    await expectActionError(
      await GET(getRequest(), { assetId: ASSET_ID }, deps),
      502,
      'solana-rpc request failed',
    );

    rwaDetail.mockRejectedValue(new UpstreamError('coingecko', 429, 'slow down'));
    await expectActionError(
      await GET(getRequest(), { assetId: ASSET_ID }, deps),
      429,
      'coingecko rate limit reached',
    );
  });
});

describe('POST /api/actions/rwa/{assetId}', () => {
  it('builds a USDC → RWA buy for the account and returns the Jupiter transaction', async () => {
    const { deps, getOrder } = makeDeps();
    const response = await POST(postRequest(), { assetId: ASSET_ID }, deps);

    expect(response.status).toBe(200);
    expectActionHeaders(response);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(getOrder).toHaveBeenCalledTimes(1);
    const params = getOrder.mock.calls[0]?.[0];
    expect(params).toEqual({
      inputMint: SOLANA_USDC_MINT,
      outputMint: MINT,
      rawAmount: '25000000',
      taker: ACCOUNT,
      excludeRouters: ['jupiterz'],
    });
    expect(params).not.toHaveProperty('slippageBps');
    expect(inspectMock).toHaveBeenCalledWith(deps.solana, MINT, deps.now);

    const body = (await response.json()) as ActionPostResponse;
    expect(body).toEqual({
      type: 'transaction',
      transaction: TAKER_TX,
      message: 'Buy NVDAx with 25 USDC',
    });
  });

  it.each([
    ['the gas sponsor pays the fee and co-signs', () => SPONSORED_TX],
    [
      'the account is the fee payer but a market maker co-signs',
      () => unsignedTx(ACCOUNT_KEY, SPONSOR_KEY),
    ],
    ['the only signer is someone else', () => unsignedTx(SPONSOR_KEY)],
  ])('links to the app instead of returning a transaction when %s', async (_label, tx) => {
    const { deps, getOrder } = makeDeps();
    getOrder.mockResolvedValue(
      order({ transaction: tx(), gasless: true, signatureFeePayer: SPONSOR }),
    );
    const response = await POST(
      postRequest({ mint: MINT, amount: '100.50' }),
      { assetId: ASSET_ID },
      deps,
    );

    expect(response.status).toBe(200);
    expectActionHeaders(response);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = (await response.json()) as ActionPostResponse;
    expect(body).toEqual({
      type: 'external-link',
      externalLink: `${ORIGIN}/app?asset=nvidia&mint=${MINT}&amount=100.5`,
      message: 'This order is gas-free and must be completed in Reiy.',
    });
    expect(body).not.toHaveProperty('transaction');
  });

  it('decides on the transaction signers, not on Jupiter’s gasless flag', async () => {
    const { deps, getOrder } = makeDeps();
    getOrder.mockResolvedValue(order({ gasless: true, signatureFeePayer: SPONSOR }));
    const plain = (await (
      await POST(postRequest(), { assetId: ASSET_ID }, deps)
    ).json()) as ActionPostResponse;
    expect(plain.type).toBe('transaction');

    getOrder.mockResolvedValue(order({ transaction: SPONSORED_TX, gasless: false }));
    const linked = (await (
      await POST(postRequest(), { assetId: ASSET_ID }, deps)
    ).json()) as ActionPostResponse;
    expect(linked.type).toBe('external-link');
  });

  it('builds the app link from the request origin with every value URL-encoded', async () => {
    const { deps, getOrder } = makeDeps();
    getOrder.mockResolvedValue(order({ transaction: SPONSORED_TX }));
    const request = new Request(
      `http://localhost:3000/api/actions/rwa/${ASSET_ID}?mint=${MINT}&amount=0.000001`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ account: ACCOUNT }),
      },
    );
    const body = (await (await POST(request, { assetId: ASSET_ID }, deps)).json()) as {
      externalLink: string;
    };
    const link = new URL(body.externalLink);
    expect(link.origin + link.pathname).toBe('http://localhost:3000/app');
    expect(Object.fromEntries(link.searchParams)).toEqual({
      asset: ASSET_ID,
      mint: MINT,
      amount: '0.000001',
    });
  });

  it.each([
    ['not base64', 'BASE64TX!!'],
    ['base64 of garbage', Buffer.from('definitely not a transaction').toString('base64')],
  ])('maps a Jupiter transaction that is %s to a 502 Actions error', async (_label, tx) => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { deps, getOrder } = makeDeps();
    getOrder.mockResolvedValue(order({ transaction: tx }));
    await expectActionError(
      await POST(postRequest(), { assetId: ASSET_ID }, deps),
      502,
      'jupiter request failed',
    );
    expect(errorSpy).toHaveBeenCalledWith(expect.stringMatching(/undecodable transaction/));
  });

  it.each([
    ['0.000001', '1', '0.000001'],
    ['12.345678', '12345678', '12.345678'],
    ['0.1', '100000', '0.1'],
    ['100.50', '100500000', '100.5'],
    ['10000', '10000000000', '10000'],
  ])('converts amount %s to exactly %s raw USDC units', async (amount, raw, shown) => {
    const { deps, getOrder } = makeDeps();
    const response = await POST(postRequest({ mint: MINT, amount }), { assetId: ASSET_ID }, deps);
    expect(response.status).toBe(200);
    expect(getOrder.mock.calls[0]?.[0].rawAmount).toBe(raw);
    expect(((await response.json()) as { message: string }).message).toBe(
      `Buy NVDAx with ${shown} USDC`,
    );
  });

  it.each([
    ['0', /greater than 0/],
    ['-5', /at most 6 decimals/],
    ['1.1234567', /at most 6 decimals/],
    ['10000.01', /at most 10,000 USDC/],
    ['1e3', /at most 6 decimals/],
    ['abc', /at most 6 decimals/],
    ['', /Missing amount/],
  ])('rejects amount %o with 400 before any upstream call', async (amount, message) => {
    const { deps, rwaDetail, getOrder } = makeDeps();
    const response = await POST(postRequest({ mint: MINT, amount }), { assetId: ASSET_ID }, deps);
    await expectActionError(response, 400, message);
    expect(rwaDetail).not.toHaveBeenCalled();
    expect(getOrder).not.toHaveBeenCalled();
  });

  it('rejects a missing amount with 400', async () => {
    const { deps } = makeDeps();
    const response = await POST(postRequest({ mint: MINT }), { assetId: ASSET_ID }, deps);
    await expectActionError(response, 400, /Missing amount/);
  });

  it.each([
    ['no account', {}],
    ['a non-string account', { account: 42 }],
    ['a non-base58 account', { account: 'not a wallet!' }],
    [
      'a base58 string of the wrong length',
      { account: '1111111111111111111111111111111111111111111' },
    ],
    ['a JSON null body', null],
  ])('rejects %s with 400', async (_label, body) => {
    const { deps, getOrder } = makeDeps();
    const response = await POST(postRequest(undefined, body), { assetId: ASSET_ID }, deps);
    await expectActionError(response, 400, /Invalid account/);
    expect(getOrder).not.toHaveBeenCalled();
  });

  it('rejects a body that is not JSON with 400', async () => {
    const { deps } = makeDeps();
    const response = await POST(postRequest(undefined, '{oops'), { assetId: ASSET_ID }, deps);
    await expectActionError(response, 400, /Body must be JSON/);
  });

  it('re-checks that the mint belongs to the asset', async () => {
    const { deps, getOrder } = makeDeps();
    const response = await POST(
      postRequest({ mint: OTHER_MINT, amount: '25' }),
      { assetId: ASSET_ID },
      deps,
    );
    await expectActionError(response, 400, /is not a Solana token of nvidia/);
    expect(getOrder).not.toHaveBeenCalled();
  });

  it('refuses a blocked mint with 403 and the reason', async () => {
    inspectMock.mockResolvedValue(
      safety({ isPaused: true, canTrade: false, blockReason: 'MINT_PAUSED_BY_ISSUER' }),
    );
    const { deps, getOrder } = makeDeps();
    const response = await POST(postRequest(), { assetId: ASSET_ID }, deps);
    await expectActionError(response, 403, 'Trading is paused by the issuer of this token.');
    expect(getOrder).not.toHaveBeenCalled();
  });

  it('returns 422, not 502, when Jupiter answers 400 because nothing quoted', async () => {
    const { deps, getOrder } = makeDeps();
    getOrder.mockRejectedValue(new JupiterNoQuoteError('GET /order failed with HTTP 400'));
    await expectActionError(
      await POST(postRequest(), { assetId: ASSET_ID }, deps),
      422,
      'No market maker or route quoted this swap right now. Try again later.',
    );
  });

  it('returns 422 with Jupiter’s reason when no transaction was built', async () => {
    const { deps, getOrder } = makeDeps();
    getOrder.mockResolvedValue(
      order({
        transaction: null,
        error: { code: 1, reason: 'INSUFFICIENT_FUNDS', message: 'Insufficient funds' },
      }),
    );
    await expectActionError(
      await POST(postRequest(), { assetId: ASSET_ID }, deps),
      422,
      'Not enough USDC in this wallet for this amount.',
    );

    getOrder.mockResolvedValue(
      order({
        transaction: null,
        error: { code: 7, reason: 'UNKNOWN', message: 'Route not found' },
      }),
    );
    await expectActionError(
      await POST(postRequest(), { assetId: ASSET_ID }, deps),
      422,
      'Jupiter could not build this swap: Route not found',
    );

    getOrder.mockResolvedValue(order({ transaction: null, error: null }));
    await expectActionError(
      await POST(postRequest(), { assetId: ASSET_ID }, deps),
      422,
      /Jupiter could not build this swap/,
    );
  });

  it('maps Jupiter HTTP failures to the Actions error shape', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { deps, getOrder } = makeDeps();
    getOrder.mockRejectedValue(new JupiterHttpError(500, 'GET /order failed with HTTP 500'));
    await expectActionError(
      await POST(postRequest(), { assetId: ASSET_ID }, deps),
      502,
      'jupiter request failed',
    );

    getOrder.mockRejectedValue(new JupiterHttpError(429, 'GET /order failed with HTTP 429'));
    await expectActionError(
      await POST(postRequest(), { assetId: ASSET_ID }, deps),
      429,
      'jupiter rate limit reached',
    );
  });
});
