import { SOLANA_USDC_MINT } from '@reiy/core';
import type { TokenSafetyReport } from '@reiy/core';
import type { JupiterClient, JupiterOrder, JupiterOrderParams } from '@reiy/jupiter';
import { findAssociatedTokenAddress, inspectRwaMintSafety } from '@reiy/solana';
import type * as SolanaModule from '@reiy/solana';
import { PublicKey } from '@solana/web3.js';
import type { Connection } from '@solana/web3.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { withErrorHandling } from '@/server/http';
import type { CommandAssetView } from './hub';
import { handleCommandPrepare } from './prepare';
import type { CommandPrepareDeps } from './prepare';
import {
  ASSET_ID,
  NVDAON,
  NVDAX,
  NVIDIA_TOKENS,
  PRE_MARKET_MS,
  REGULAR_SESSION_MS,
  TAKER,
  address,
  eodQuote,
  fakeCoinGecko,
  nvidiaDetail,
  pausedReport,
  safeReport,
} from './test-support';
import type { FakeMarket } from './test-support';

vi.mock('@reiy/solana', async (importOriginal) => {
  const actual = await importOriginal<typeof SolanaModule>();
  return { ...actual, inspectRwaMintSafety: vi.fn() };
});

const inspectMock = vi.mocked(inspectRwaMintSafety);

const BUY_ID = `buy_below_reference:${ASSET_ID}:${NVDAX}`;
const TAKE_PROFIT_ID = `take_profit:${ASSET_ID}:${NVDAON}`;

function order(params: JupiterOrderParams, overrides: Partial<JupiterOrder> = {}): JupiterOrder {
  return {
    requestId: `req-${params.outputMint === SOLANA_USDC_MINT ? 'sell' : params.outputMint}`,
    inputMint: params.inputMint,
    outputMint: params.outputMint,
    inAmount: params.rawAmount,
    outAmount: '1',
    otherAmountThreshold: null,
    slippageBps: null,
    priceImpact: null,
    router: 'metis',
    mode: 'ultra',
    taker: params.taker,
    transaction: 'AQAB',
    transactionVersion: 0,
    lastValidBlockHeight: null,
    expireAt: null,
    gasless: true,
    signatureFeePayer: address(99),
    signatureFeeLamports: 5000,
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

let market: FakeMarket;
let reports: Record<string, TokenSafetyReport>;
let orders: Record<string, Partial<JupiterOrder> | Error>;
/** Raw balance of the taker's NVDAon ATA. */
let ataAmount: string;
/** Raw balance of the taker's USDC ATA; `null` when it has none. */
let usdcAmount: string | null;
let lamports: number;

function makeDeps() {
  const coingecko = fakeCoinGecko(market);
  const getOrder = vi.fn(async (params: JupiterOrderParams) => {
    const mint = params.outputMint === SOLANA_USDC_MINT ? params.inputMint : params.outputMint;
    const outcome = orders[mint] ?? {};
    if (outcome instanceof Error) throw outcome;
    return order(params, outcome);
  });
  const getParsedTokenAccountsByOwner = vi.fn(
    async (_owner: PublicKey, filter: { mint: PublicKey }) => {
      const mint = filter.mint.toBase58();
      const usdc = mint === SOLANA_USDC_MINT;
      const amount = usdc ? usdcAmount : mint === NVDAON ? ataAmount : null;
      const account = {
        pubkey: new PublicKey(findAssociatedTokenAddress(TAKER, mint, !usdc)),
        account: {
          data: {
            program: usdc ? 'spl-token' : 'spl-token-2022',
            parsed: {
              type: 'account',
              info: { mint, owner: TAKER, state: 'initialized', tokenAmount: { amount } },
            },
            space: 165,
          },
          executable: false,
          lamports: 0,
          owner: PublicKey.default,
        },
      };
      return { context: { slot: 1 }, value: amount === null ? [] : [account] };
    },
  );
  const getBalance = vi.fn(async () => lamports);
  const getQuote = vi.fn(async (symbol: string) => eodQuote(symbol, 100));
  const deps: CommandPrepareDeps = {
    coingecko: coingecko as unknown as CommandPrepareDeps['coingecko'],
    jupiter: { getOrder, execute: vi.fn() } as unknown as JupiterClient,
    solana: { getParsedTokenAccountsByOwner, getBalance } as unknown as Connection,
    referencePrice: { getQuote },
    now: () => PRE_MARKET_MS,
  };
  return { deps, coingecko, getOrder, getQuote, getParsedTokenAccountsByOwner, getBalance };
}

const handler = withErrorHandling(handleCommandPrepare);

async function prepare(
  body: unknown,
  fakes = makeDeps(),
  getHub?: Parameters<typeof handleCommandPrepare>[2],
) {
  const response = await handler(
    new Request('http://localhost/api/commands/prepare', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    fakes.deps,
    getHub,
  );
  const json = (await response.json()) as {
    data?: Record<string, unknown>;
    error?: { code: string; message: string; details?: Record<string, unknown> };
  };
  return { status: response.status, response, json, fakes };
}

beforeEach(() => {
  market = {
    details: [nvidiaDetail(NVIDIA_TOKENS)],
    prices: { [NVDAX]: '99', [NVDAON]: '100' },
    reserves: { [NVDAX]: '1000000', [NVDAON]: '2000000' },
    wallets: {},
  };
  reports = { [NVDAX]: safeReport(NVDAX), [NVDAON]: safeReport(NVDAON) };
  orders = {};
  ataAmount = '1000000001';
  usdcAmount = '100000000';
  lamports = 0;
  inspectMock.mockReset();
  inspectMock.mockImplementation(async (_reader, mint) => {
    const report = reports[mint];
    if (!report) throw new Error(`no report for ${mint}`);
    return report;
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('POST /api/commands/prepare: buy', () => {
  it('quotes both tokens for the same USDC amount and picks the one with more shares', async () => {
    // NVDAon has a 2x multiplier: 0.101 raw shares become 0.202 displayed shares.
    reports[NVDAON] = safeReport(NVDAON, { activeMultiplier: 2 });
    orders = { [NVDAX]: { outAmount: '20000000' }, [NVDAON]: { outAmount: '10100000' } };

    const { status, response, json, fakes } = await prepare({
      commandId: BUY_ID,
      amount: '20',
      taker: TAKER,
    });

    expect(status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    // Same raw USDC amount, nothing that would switch Jupiter out of automatic gasless.
    expect(fakes.getOrder.mock.calls.map(([params]) => params)).toStrictEqual([
      { inputMint: SOLANA_USDC_MINT, outputMint: NVDAX, rawAmount: '20000000', taker: TAKER },
      { inputMint: SOLANA_USDC_MINT, outputMint: NVDAON, rawAmount: '20000000', taker: TAKER },
    ]);
    expect(json.data).toStrictEqual({
      requestId: `req-${NVDAON}`,
      transaction: 'AQAB',
      inAmount: '20000000',
      outAmount: '10100000',
      gasless: true,
      router: 'metis',
      feeBps: 10,
      expireAt: null,
      safety: reports[NVDAON],
      commandId: BUY_ID,
      chosen: {
        mint: NVDAON,
        symbol: 'NVDAon',
        issuerId: 'ondo-tokenized-assets',
        shares: '0.202',
        outAmount: '10100000',
      },
      alternatives: [
        {
          mint: NVDAX,
          symbol: 'NVDAx',
          issuerId: 'xstocks-ecosystem',
          shares: '0.2',
          chosenAdvantagePct: 1,
          skipReason: null,
        },
      ],
      explanation: 'NVDAon gives 1.0% more NVIDIA shares than NVDAx for $20 after fees.',
    });
    // Every token was checked by the safety guard, fresh.
    expect(inspectMock.mock.calls.map(([, mint]) => mint)).toEqual([NVDAX, NVDAON]);
  });

  it('uses the hub snapshot when the hub watches the asset', async () => {
    const fakes = makeDeps();
    const view: CommandAssetView = {
      session: 'PRE_MARKET',
      asset: {
        assetId: ASSET_ID,
        assetName: 'NVIDIA',
        ticker: 'NVDA',
        assetImage: null,
        reference: { closeUsd: 100, date: '2026-12-08' },
        tokens: [
          {
            mint: NVDAX,
            symbol: 'NVDAx',
            issuerId: 'xstocks-ecosystem',
            priceUsd: 98,
            reserveUsd: 1_000_000,
            safety: null,
          },
        ],
      },
    };
    const peekAsset = vi.fn(() => view);
    const { status, json } = await prepare(
      { commandId: BUY_ID, amount: '20', taker: TAKER },
      fakes,
      () => ({ peekAsset }),
    );
    expect(status).toBe(200);
    expect(peekAsset).toHaveBeenCalledWith(ASSET_ID);
    expect(fakes.coingecko.rwaDetail).not.toHaveBeenCalled();
    expect(fakes.getQuote).not.toHaveBeenCalled();
    expect(json.data).toMatchObject({
      chosen: { mint: NVDAX },
      alternatives: [],
      explanation: 'NVDAx is the only NVIDIA token quoted for $20 after fees.',
    });
  });

  it('reports a token Jupiter cannot build for as a skipped alternative', async () => {
    orders = {
      [NVDAX]: { outAmount: '20000000' },
      [NVDAON]: {
        transaction: null,
        error: { reason: 'BELOW_GASLESS_MINIMUM', code: 3, message: 'Minimum $10' },
      },
    };
    const { status, json } = await prepare({ commandId: BUY_ID, amount: '20', taker: TAKER });
    expect(status).toBe(200);
    expect(json.data).toMatchObject({
      chosen: { mint: NVDAX, shares: '0.2' },
      alternatives: [
        { mint: NVDAON, shares: null, chosenAdvantagePct: null, skipReason: 'ORDER_NOT_BUILDABLE' },
      ],
      explanation: 'NVDAx is the only NVIDIA token quoted for $20 after fees.',
    });
  });

  it('answers like /api/swap/quote when no token can be ordered', async () => {
    orders = {
      [NVDAX]: {
        transaction: null,
        error: { reason: 'BELOW_GASLESS_MINIMUM', code: 3, message: 'Minimum $10' },
      },
      [NVDAON]: new Error('network'),
    };
    const { status, json } = await prepare({ commandId: BUY_ID, amount: '5', taker: TAKER });
    expect(status).toBe(422);
    expect(json.error).toMatchObject({
      code: 'ORDER_NOT_BUILDABLE',
      details: { reason: 'BELOW_GASLESS_MINIMUM', code: 3 },
    });
  });

  it('skips a token without a fresh safety report and fails when the command token has none', async () => {
    delete reports[NVDAON];
    const ok = await prepare({ commandId: BUY_ID, amount: '20', taker: TAKER });
    expect(ok.status).toBe(200);
    expect(ok.fakes.getOrder).toHaveBeenCalledTimes(1);

    delete reports[NVDAX];
    const failed = await prepare({ commandId: BUY_ID, amount: '20', taker: TAKER });
    expect(failed.status).toBe(500);
    expect(failed.fakes.getOrder).not.toHaveBeenCalled();
  });
});

describe('POST /api/commands/prepare: wallet funds', () => {
  it.each([
    ['no USDC account', null, '0'],
    ['0 USDC', '0', '0'],
    ['19.99 USDC', '19990000', '19990000'],
  ])('returns 422 INSUFFICIENT_FUNDS for %s and never calls Jupiter', async (_l, usdc, haveRaw) => {
    usdcAmount = usdc;
    const { status, json, fakes } = await prepare({
      commandId: BUY_ID,
      amount: '20',
      taker: TAKER,
    });
    expect(status).toBe(422);
    expect(json.error).toMatchObject({
      code: 'ORDER_NOT_BUILDABLE',
      details: {
        reason: 'INSUFFICIENT_FUNDS',
        code: null,
        mint: SOLANA_USDC_MINT,
        needRaw: '20000000',
        haveRaw,
      },
    });
    expect(fakes.getOrder).not.toHaveBeenCalled();
    // One balance read for the whole buy, whatever the number of candidates.
    expect(fakes.getParsedTokenAccountsByOwner).toHaveBeenCalledTimes(1);
  });

  it('returns 422 INSUFFICIENT_SOL_FOR_GAS when the chosen order is not gasless and SOL is short', async () => {
    orders = {
      [NVDAX]: { outAmount: '20000000', gasless: false, signatureFeePayer: TAKER },
      [NVDAON]: { outAmount: '1', gasless: false, signatureFeePayer: TAKER },
    };
    lamports = 0;
    const { status, json, fakes } = await prepare({
      commandId: BUY_ID,
      amount: '20',
      taker: TAKER,
    });
    expect(status).toBe(422);
    expect(json.error).toMatchObject({
      code: 'ORDER_NOT_BUILDABLE',
      details: { reason: 'INSUFFICIENT_SOL_FOR_GAS', needLamports: '5000000', haveLamports: '0' },
    });
    expect(json).not.toHaveProperty('data');
    expect(fakes.getBalance).toHaveBeenCalledTimes(1);
  });

  it('returns a gasless order to a wallet with 0 SOL without reading SOL', async () => {
    lamports = 0;
    const { status, json, fakes } = await prepare({
      commandId: BUY_ID,
      amount: '20',
      taker: TAKER,
    });
    expect(status).toBe(200);
    expect(json.data).toMatchObject({ gasless: true, transaction: 'AQAB' });
    expect(fakes.getBalance).not.toHaveBeenCalled();
  });

  it('returns a self-paid order when the taker holds enough SOL', async () => {
    orders = { [NVDAX]: { gasless: false, signatureFeePayer: TAKER } };
    lamports = 10_000_000;
    const { status, json } = await prepare({ commandId: BUY_ID, amount: '20', taker: TAKER });
    expect(status).toBe(200);
    expect(json.data).toMatchObject({ gasless: false });
  });

  it('returns 422 INSUFFICIENT_FUNDS for a take-profit when the ATA is empty', async () => {
    market.wallets = { [TAKER]: { [NVDAON]: ['10.00000001', '90'] } };
    ataAmount = '0';
    const { status, json, fakes } = await prepare({ commandId: TAKE_PROFIT_ID, taker: TAKER });
    expect(status).toBe(422);
    expect(json.error).toMatchObject({
      code: 'ORDER_NOT_BUILDABLE',
      details: { reason: 'INSUFFICIENT_FUNDS', mint: NVDAON, haveRaw: '0' },
    });
    expect(fakes.getOrder).not.toHaveBeenCalled();
  });
});

describe('POST /api/commands/prepare: stale commands', () => {
  it('returns 409 COMMAND_STALE MARKET_OPEN for a buy during the regular NYSE session', async () => {
    // 2% below the close, but the NYSE is open: the close is not the latest stock price.
    market.prices[NVDAX] = '98';
    const fakes = makeDeps();
    fakes.deps.now = () => REGULAR_SESSION_MS;
    const { status, json } = await prepare(
      { commandId: BUY_ID, amount: '20', taker: TAKER },
      fakes,
    );
    expect(status).toBe(409);
    expect(json.error).toMatchObject({
      code: 'COMMAND_STALE',
      message: 'The US market is open: buy commands return when it closes',
      details: { reason: 'MARKET_OPEN', current: { id: BUY_ID, metrics: { session: 'REGULAR' } } },
    });
    expect(fakes.getOrder).not.toHaveBeenCalled();
  });

  it('returns 409 COMMAND_STALE with the current command when the trigger is gone', async () => {
    // 0.4% below the close: under the 0.5% exit threshold.
    market.prices[NVDAX] = '99.6';
    const { status, json, fakes } = await prepare({
      commandId: BUY_ID,
      amount: '20',
      taker: TAKER,
    });
    expect(status).toBe(409);
    expect(json.error).toMatchObject({
      code: 'COMMAND_STALE',
      details: {
        reason: 'TRIGGER_GONE',
        attribution: 'Powered by CoinGecko API',
        current: {
          id: BUY_ID,
          title: 'Buy NVIDIA 0.4% below the NYSE close of Dec 8, through NVDAx',
          metrics: { priceUsd: 99.6, referenceCloseUsd: 100 },
        },
      },
    });
    expect(fakes.getOrder).not.toHaveBeenCalled();
  });

  it('returns 409 COMMAND_STALE TOKEN_BLOCKED when the guard now blocks the token', async () => {
    reports[NVDAX] = pausedReport(NVDAX);
    const { status, json, fakes } = await prepare({
      commandId: BUY_ID,
      amount: '20',
      taker: TAKER,
    });
    expect(status).toBe(409);
    expect(json.error?.details).toMatchObject({ reason: 'TOKEN_BLOCKED', current: { id: BUY_ID } });
    expect(fakes.getOrder).not.toHaveBeenCalled();
  });

  it('returns 409 COMMAND_STALE TOKEN_MISSING for a mint the asset no longer lists', async () => {
    const { status, json } = await prepare({
      commandId: `buy_below_reference:${ASSET_ID}:${address(77)}`,
      amount: '20',
      taker: TAKER,
    });
    expect(status).toBe(409);
    expect(json.error?.details).toEqual({
      reason: 'TOKEN_MISSING',
      current: null,
      attribution: 'Powered by CoinGecko API',
    });
  });

  it('returns 409 COMMAND_STALE NO_REFERENCE without a reference close', async () => {
    const fakes = makeDeps();
    fakes.getQuote.mockRejectedValue(new Error('feed down'));
    const { status, json } = await prepare(
      { commandId: BUY_ID, amount: '20', taker: TAKER },
      fakes,
    );
    expect(status).toBe(409);
    expect(json.error?.details).toMatchObject({ reason: 'NO_REFERENCE' });
  });
});

describe('POST /api/commands/prepare: sell (take_profit)', () => {
  it('sells half of the raw ATA balance, rounded down', async () => {
    market.wallets = { [TAKER]: { [NVDAON]: ['10.00000001', '90'] } };
    orders = { [NVDAON]: { outAmount: '499000000' } };
    const { status, json, fakes } = await prepare({ commandId: TAKE_PROFIT_ID, taker: TAKER });

    expect(status).toBe(200);
    expect(fakes.coingecko.walletBalances).toHaveBeenCalledWith(TAKER);
    expect(fakes.getOrder.mock.calls.map(([params]) => params)).toStrictEqual([
      { inputMint: NVDAON, outputMint: SOLANA_USDC_MINT, rawAmount: '500000000', taker: TAKER },
    ]);
    expect(json.data).toMatchObject({
      commandId: TAKE_PROFIT_ID,
      inAmount: '500000000',
      outAmount: '499000000',
      chosen: { mint: NVDAON, symbol: 'NVDAon', shares: '5', outAmount: '499000000' },
      alternatives: [],
      explanation: null,
    });
  });

  it('ignores the amount of a sell command and rejects a one-unit position', async () => {
    market.wallets = { [TAKER]: { [NVDAON]: ['0.00000001', '90'] } };
    ataAmount = '1';
    const { status, json } = await prepare({
      commandId: TAKE_PROFIT_ID,
      amount: '3',
      taker: TAKER,
    });
    expect(status).toBe(400);
    expect(json.error?.message).toMatch(/too small/);
  });

  it('returns 409 COMMAND_STALE when the gain fell under the take-profit threshold', async () => {
    market.wallets = { [TAKER]: { [NVDAON]: ['10', '97'] } };
    const { status, json } = await prepare({ commandId: TAKE_PROFIT_ID, taker: TAKER });
    expect(status).toBe(409);
    expect(json.error?.details).toMatchObject({
      reason: 'TRIGGER_GONE',
      current: { title: 'You are up 3.1% on NVIDIA — sell half?' },
    });
  });

  it('reports no current command when the wallet does not hold the token', async () => {
    const { status, json } = await prepare({ commandId: TAKE_PROFIT_ID, taker: TAKER });
    expect(status).toBe(409);
    expect(json.error?.details).toMatchObject({ reason: 'TRIGGER_GONE', current: null });
  });
});

describe('POST /api/commands/prepare: validation', () => {
  it.each([
    ['an off-hours gap', `off_hours_gap:${ASSET_ID}:${NVDAX}`],
    ['a safety alert', `safety_alert:${ASSET_ID}:${NVDAX}`],
  ])('rejects %s (a view command) with 400 before any upstream call', async (_label, commandId) => {
    const { status, json, fakes } = await prepare({ commandId, amount: '20', taker: TAKER });
    expect(status).toBe(400);
    expect(json.error?.message).toMatch(/no order/);
    expect(fakes.coingecko.rwaDetail).not.toHaveBeenCalled();
    expect(inspectMock).not.toHaveBeenCalled();
  });

  it.each([
    ['a malformed command id', { commandId: 'buy:nvidia', amount: '20', taker: TAKER }],
    [
      'an unknown command type',
      { commandId: `moon:${ASSET_ID}:${NVDAX}`, amount: '20', taker: TAKER },
    ],
    ['a mint that is not an address', { commandId: `${BUY_ID}0OIl`, amount: '20', taker: TAKER }],
    ['a bad taker', { commandId: BUY_ID, amount: '20', taker: 'nope' }],
    ['an unknown field', { commandId: BUY_ID, amount: '20', taker: TAKER, slippageBps: 50 }],
    ['a buy without amount', { commandId: BUY_ID, taker: TAKER }],
    ['a zero amount', { commandId: BUY_ID, amount: '0', taker: TAKER }],
    ['too many USDC decimals', { commandId: BUY_ID, amount: '1.0000001', taker: TAKER }],
    ['a signed amount', { commandId: BUY_ID, amount: '-5', taker: TAKER }],
    ['a non-JSON body', '{nope'],
  ])('rejects %s with 400 before any upstream call', async (_label, body) => {
    const { status, json, fakes } = await prepare(body);
    expect(status).toBe(400);
    expect(json.error?.code).toBe('BAD_REQUEST');
    expect(fakes.coingecko.rwaDetail).not.toHaveBeenCalled();
    expect(fakes.getOrder).not.toHaveBeenCalled();
  });

  it.each([
    ['its buy command', 'buy_below_reference'],
    ['its safety alert', 'safety_alert'],
  ])(
    'refuses %s of the devnet demo asset with 400 before any upstream call',
    async (_label, type) => {
      const demoMint = address(41);
      const getHub = vi.fn(() => ({ peekAsset: vi.fn() }));
      const { status, json, fakes } = await prepare(
        { commandId: `${type}:reiy-demo:${demoMint}`, amount: '20', taker: TAKER },
        makeDeps(),
        getHub,
      );
      expect(status).toBe(400);
      expect(json.error).toMatchObject({
        code: 'BAD_REQUEST',
        message: 'This is a devnet demo token; it cannot be bought.',
      });
      expect(getHub).not.toHaveBeenCalled();
      expect(fakes.coingecko.rwaDetail).not.toHaveBeenCalled();
      expect(inspectMock).not.toHaveBeenCalled();
      expect(fakes.getOrder).not.toHaveBeenCalled();
    },
  );

  it('maps an unknown asset to 404', async () => {
    const { status } = await prepare({
      commandId: `buy_below_reference:no-such-asset:${NVDAX}`,
      amount: '20',
      taker: TAKER,
    });
    expect(status).toBe(404);
  });
});
