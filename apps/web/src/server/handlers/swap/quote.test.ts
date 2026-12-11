import { SOLANA_USDC_MINT } from '@reiy/core';
import type { TokenSafetyReport } from '@reiy/core';
import { JupiterHttpError, JupiterNoQuoteError } from '@reiy/jupiter';
import type { JupiterClient, JupiterOrder, JupiterOrderParams } from '@reiy/jupiter';
import { findAssociatedTokenAddress, inspectRwaMintSafety } from '@reiy/solana';
import type * as SolanaModule from '@reiy/solana';
import { PublicKey } from '@solana/web3.js';
import type { Connection } from '@solana/web3.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { withErrorHandling } from '@/server/http';
import { handleSwapQuote } from './quote';
import type { SwapQuoteDeps } from './quote';

vi.mock('@reiy/solana', async (importOriginal) => {
  const actual = await importOriginal<typeof SolanaModule>();
  return { ...actual, inspectRwaMintSafety: vi.fn(actual.inspectRwaMintSafety) };
});

const inspectMock = vi.mocked(inspectRwaMintSafety);

const address = (byte: number) => new PublicKey(new Uint8Array(32).fill(byte)).toBase58();
const RWA_MINT = address(7);
const TAKER = address(9);
const JUPITER_PAYER = address(11);
const LEGACY_TOKEN_PROGRAM = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const NOW_MS = 1_800_000_000_000;

function safetyReport(overrides: Partial<TokenSafetyReport> = {}): TokenSafetyReport {
  return {
    mint: RWA_MINT,
    isToken2022: true,
    decimals: 8,
    isPaused: false,
    inMultiplierTransitionWindow: false,
    activeMultiplier: 1,
    permanentDelegate: address(13),
    transferHookProgramId: null,
    canTrade: true,
    ...overrides,
  };
}

function jupiterOrder(params: JupiterOrderParams, overrides: Partial<JupiterOrder> = {}) {
  const order: JupiterOrder = {
    requestId: 'req-123',
    inputMint: params.inputMint,
    outputMint: params.outputMint,
    inAmount: params.rawAmount,
    outAmount: '123456',
    otherAmountThreshold: '123000',
    slippageBps: 50,
    priceImpact: -0.01,
    router: 'metis',
    mode: 'ultra',
    taker: params.taker,
    transaction: 'AQAB',
    transactionVersion: 0,
    lastValidBlockHeight: '1000',
    expireAt: null,
    gasless: false,
    signatureFeePayer: params.taker,
    signatureFeeLamports: 5000,
    prioritizationFeePayer: params.taker,
    prioritizationFeeLamports: 1000,
    rentFeePayer: params.taker,
    rentFeeLamports: 0,
    feeBps: 10,
    feeMint: SOLANA_USDC_MINT,
    platformFee: { amount: '100', feeBps: 10, feeMint: SOLANA_USDC_MINT },
    referralAccount: null,
    error: null,
    ...overrides,
  };
  return order;
}

/** The taker's Token-2022 ATA for RWA_MINT: the only account Jupiter spends from. */
const TAKER_ATA = new PublicKey(findAssociatedTokenAddress(TAKER, RWA_MINT, true));
/** The taker's USDC ATA (legacy SPL Token program): what a buy spends. */
const TAKER_USDC_ATA = new PublicKey(findAssociatedTokenAddress(TAKER, SOLANA_USDC_MINT, false));

function tokenAccount(
  amount: string,
  state = 'initialized',
  pubkey: PublicKey = TAKER_ATA,
  mint: string = RWA_MINT,
) {
  return {
    pubkey,
    account: {
      data: {
        program: mint === SOLANA_USDC_MINT ? 'spl-token' : 'spl-token-2022',
        parsed: {
          type: 'account',
          info: { mint, owner: TAKER, state, tokenAmount: { amount } },
        },
        space: 165,
      },
      executable: false,
      lamports: 0,
      owner: PublicKey.default,
    },
  };
}

/** Minimal initialized legacy SPL Token mint account (82 bytes). */
function legacyMintAccount(decimals: number) {
  const data = Buffer.alloc(82);
  data.writeUInt8(decimals, 44);
  data.writeUInt8(1, 45);
  return { owner: LEGACY_TOKEN_PROGRAM, data, executable: false, lamports: 1, rentEpoch: 0 };
}

function usdcAccount(amount: string) {
  return tokenAccount(amount, 'initialized', TAKER_USDC_ATA, SOLANA_USDC_MINT);
}

let orderOverrides: Partial<JupiterOrder>;
/** The taker's accounts of RWA_MINT. */
let tokenAccounts: unknown[];
/** The taker's USDC accounts. */
let usdcAccounts: unknown[];
let lamports: number;

function makeDeps() {
  const getAccountInfo = vi.fn(async () => legacyMintAccount(8));
  const getParsedTokenAccountsByOwner = vi.fn(
    async (_owner: PublicKey, filter: { mint: PublicKey }) => ({
      context: { slot: 1 },
      value: filter.mint.toBase58() === SOLANA_USDC_MINT ? usdcAccounts : tokenAccounts,
    }),
  );
  const getBalance = vi.fn(async () => lamports);
  const getOrder = vi.fn(async (params: JupiterOrderParams) =>
    jupiterOrder(params, orderOverrides),
  );
  const execute = vi.fn();
  const now = vi.fn(() => NOW_MS);
  const deps: SwapQuoteDeps = {
    solana: { getAccountInfo, getParsedTokenAccountsByOwner, getBalance } as unknown as Connection,
    jupiter: { getOrder, execute } as unknown as JupiterClient,
    now,
  };
  return { deps, getAccountInfo, getParsedTokenAccountsByOwner, getBalance, getOrder };
}

let fakes: ReturnType<typeof makeDeps>;

function quoteRequest(body: unknown): Request {
  return new Request('http://localhost/api/swap/quote', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const handler = withErrorHandling(handleSwapQuote);

async function quote(body: unknown) {
  const response = await handler(quoteRequest(body), fakes.deps);
  const json = (await response.json()) as {
    data?: Record<string, unknown>;
    error?: { code: string; message: string; details?: unknown };
  };
  return { response, status: response.status, json };
}

function buyBody(overrides: Record<string, unknown> = {}) {
  return {
    issuer: 'xstocks',
    side: 'buy',
    rwaMint: RWA_MINT,
    amount: '25',
    taker: TAKER,
    ...overrides,
  };
}

function sellBody(overrides: Record<string, unknown> = {}) {
  return buyBody({ side: 'sell', ...overrides });
}

function orderParams(): JupiterOrderParams {
  expect(fakes.getOrder).toHaveBeenCalledTimes(1);
  return fakes.getOrder.mock.calls[0]![0];
}

beforeEach(() => {
  orderOverrides = {};
  tokenAccounts = [tokenAccount('1000000000')];
  usdcAccounts = [usdcAccount('500000000')];
  lamports = 1_000_000_000;
  inspectMock.mockReset();
  inspectMock.mockResolvedValue(safetyReport());
  fakes = makeDeps();
});

describe('POST /api/swap/quote: buy', () => {
  it('quotes USDC -> RWA with the exact raw USDC amount and returns the API.md shape', async () => {
    const { response, status, json } = await quote(buyBody());

    expect(status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(orderParams()).toStrictEqual({
      inputMint: SOLANA_USDC_MINT,
      outputMint: RWA_MINT,
      rawAmount: '25000000',
      taker: TAKER,
    });
    expect(json).toStrictEqual({
      data: {
        requestId: 'req-123',
        transaction: 'AQAB',
        inAmount: '25000000',
        outAmount: '123456',
        gasless: false,
        router: 'metis',
        feeBps: 10,
        expireAt: null,
        safety: safetyReport(),
      },
    });
    expect(inspectMock).toHaveBeenCalledWith(fakes.deps.solana, RWA_MINT, fakes.deps.now);
    // A buy reads the taker's USDC balance once, never its RWA balance.
    expect(fakes.getParsedTokenAccountsByOwner).toHaveBeenCalledTimes(1);
    const [owner, filter, commitment] = fakes.getParsedTokenAccountsByOwner.mock
      .calls[0] as unknown as [PublicKey, { mint: PublicKey }, string];
    expect(owner.toBase58()).toBe(TAKER);
    expect(filter.mint.toBase58()).toBe(SOLANA_USDC_MINT);
    expect(commitment).toBe('confirmed');
  });

  it.each([
    ['no USDC account', () => [], '0'],
    ['0 USDC', () => [usdcAccount('0')], '0'],
    ['less USDC than the order', () => [usdcAccount('24999999')], '24999999'],
    [
      'a frozen USDC account',
      () => [tokenAccount('900000000', 'frozen', TAKER_USDC_ATA, SOLANA_USDC_MINT)],
      '0',
    ],
  ])(
    'returns 422 INSUFFICIENT_FUNDS for %s before calling Jupiter',
    async (_label, accounts, haveRaw) => {
      usdcAccounts = accounts();
      const { status, json } = await quote(buyBody({ amount: '25' }));
      expect(status).toBe(422);
      expect(json.error?.code).toBe('ORDER_NOT_BUILDABLE');
      expect(json.error?.details).toStrictEqual({
        reason: 'INSUFFICIENT_FUNDS',
        code: null,
        mint: SOLANA_USDC_MINT,
        needRaw: '25000000',
        haveRaw,
      });
      expect(fakes.getOrder).not.toHaveBeenCalled();
    },
  );

  it('accepts a USDC balance equal to the order amount', async () => {
    usdcAccounts = [usdcAccount('25000000')];
    const { status } = await quote(buyBody({ amount: '25' }));
    expect(status).toBe(200);
  });

  it('ignores USDC outside the associated token account, since Jupiter spends from it', async () => {
    usdcAccounts = [tokenAccount('900000000', 'initialized', PublicKey.unique(), SOLANA_USDC_MINT)];
    const { status, json } = await quote(buyBody());
    expect(status).toBe(422);
    expect(json.error?.details).toMatchObject({ reason: 'INSUFFICIENT_FUNDS', haveRaw: '0' });
  });

  it('checks the safety guard before the balance', async () => {
    inspectMock.mockResolvedValue(
      safetyReport({ canTrade: false, isPaused: true, blockReason: 'MINT_PAUSED_BY_ISSUER' }),
    );
    usdcAccounts = [];
    const { status } = await quote(buyBody());
    expect(status).toBe(409);
    expect(fakes.getParsedTokenAccountsByOwner).not.toHaveBeenCalled();
  });

  it.each([
    ['25', '25000000'],
    ['0.000001', '1'],
    ['25.5', '25500000'],
    ['100.123456', '100123456'],
    ['0010.10', '10100000'],
  ])('converts %s USDC to %s raw units', async (amount, rawAmount) => {
    const { status } = await quote(buyBody({ amount }));
    expect(status).toBe(200);
    expect(orderParams().rawAmount).toBe(rawAmount);
  });

  it('never sends slippageBps, so Jupiter stays in automatic (ultra) mode', async () => {
    await quote(buyBody());
    expect(orderParams()).not.toHaveProperty('slippageBps');
  });

  it('rejects more than 6 decimal places before any RPC or Jupiter call', async () => {
    const { status, json } = await quote(buyBody({ amount: '25.1234567' }));
    expect(status).toBe(400);
    expect(json.error?.code).toBe('BAD_REQUEST');
    expect(inspectMock).not.toHaveBeenCalled();
    expect(fakes.getOrder).not.toHaveBeenCalled();
  });

  it('rejects an amount above u64 in raw units', async () => {
    const { status } = await quote(buyBody({ amount: '18446744073709.551616' }));
    expect(status).toBe(400);
    expect(fakes.getOrder).not.toHaveBeenCalled();
  });
});

describe('POST /api/swap/quote: sell', () => {
  it('quotes RWA -> USDC from the on-chain balance', async () => {
    const { status, json } = await quote(sellBody({ amount: '1.5' }));

    expect(status).toBe(200);
    expect(orderParams()).toStrictEqual({
      inputMint: RWA_MINT,
      outputMint: SOLANA_USDC_MINT,
      rawAmount: '150000000',
      taker: TAKER,
    });
    expect(json.data?.inAmount).toBe('150000000');

    expect(fakes.getParsedTokenAccountsByOwner).toHaveBeenCalledTimes(1);
    const [owner, filter, commitment] = fakes.getParsedTokenAccountsByOwner.mock
      .calls[0] as unknown as [PublicKey, { mint: PublicKey }, string];
    expect(owner.toBase58()).toBe(TAKER);
    expect(filter.mint.toBase58()).toBe(RWA_MINT);
    expect(commitment).toBe('confirmed');
  });

  it('divides by the active Scaled UI multiplier', async () => {
    inspectMock.mockResolvedValue(safetyReport({ activeMultiplier: 1.5 }));
    tokenAccounts = [tokenAccount('5000000000')];
    const { status } = await quote(sellBody({ amount: '15' }));
    expect(status).toBe(200);
    // 15 displayed / 1.5 = 10 raw tokens = 10 * 10^8 base units.
    expect(orderParams().rawAmount).toBe('1000000000');
  });

  it('rounds down after the multiplier division', async () => {
    inspectMock.mockResolvedValue(safetyReport({ activeMultiplier: 3 }));
    const { status } = await quote(sellBody({ amount: '1' }));
    expect(status).toBe(200);
    // 1 / 3 * 10^8 = 33333333.33 -> 33333333.
    expect(orderParams().rawAmount).toBe('33333333');
  });

  it('caps the raw amount at the raw balance, never the multiplied balance', async () => {
    inspectMock.mockResolvedValue(safetyReport({ activeMultiplier: 1.5 }));
    // Raw balance 9.99999999 tokens, displayed as 14.999999985 and rounded up to "15" by a UI.
    // 15 / 1.5 = 10 tokens would exceed the raw balance, so the raw balance is sold instead.
    tokenAccounts = [tokenAccount('999999999')];
    const { status } = await quote(sellBody({ amount: '15' }));
    expect(status).toBe(200);
    expect(orderParams().rawAmount).toBe('999999999');
  });

  it('caps at the raw balance when the amount exceeds it', async () => {
    tokenAccounts = [tokenAccount('500000000')];
    const { status } = await quote(sellBody({ amount: '100' }));
    expect(status).toBe(200);
    expect(orderParams().rawAmount).toBe('500000000');
  });

  it('caps at the associated token account only, since Jupiter spends from it', async () => {
    tokenAccounts = [
      tokenAccount('900000000', 'initialized', PublicKey.unique()),
      tokenAccount('100000000'),
      tokenAccount('25', 'initialized', PublicKey.unique()),
    ];
    const { status } = await quote(sellBody({ amount: '1000' }));
    expect(status).toBe(200);
    expect(orderParams().rawAmount).toBe('100000000');
  });

  it('returns 422 INSUFFICIENT_FUNDS when the tokens sit outside the ATA only', async () => {
    tokenAccounts = [tokenAccount('900000000', 'initialized', PublicKey.unique())];
    const { status, json } = await quote(sellBody({ amount: '1' }));
    expect(status).toBe(422);
    expect(json.error?.details).toMatchObject({ reason: 'INSUFFICIENT_FUNDS' });
    expect(fakes.getOrder).not.toHaveBeenCalled();
  });

  it('returns 422 INSUFFICIENT_FUNDS when the ATA is frozen', async () => {
    tokenAccounts = [tokenAccount('900000000', 'frozen')];
    const { status, json } = await quote(sellBody({ amount: '5' }));
    expect(status).toBe(422);
    expect(json.error?.details).toMatchObject({ reason: 'INSUFFICIENT_FUNDS' });
    expect(fakes.getOrder).not.toHaveBeenCalled();
  });

  it.each([
    ['no token account', () => []],
    ['a zero balance', () => [tokenAccount('0')]],
  ])(
    'returns 422 INSUFFICIENT_FUNDS for %s and does not call Jupiter',
    async (_label, accounts) => {
      tokenAccounts = accounts();
      const { status, json } = await quote(sellBody({ amount: '1' }));
      expect(status).toBe(422);
      expect(json.error?.code).toBe('ORDER_NOT_BUILDABLE');
      expect(json.error?.details).toStrictEqual({
        reason: 'INSUFFICIENT_FUNDS',
        code: null,
        mint: RWA_MINT,
        needRaw: null,
        haveRaw: '0',
      });
      expect(fakes.getOrder).not.toHaveBeenCalled();
    },
  );

  it('returns 400 when the amount rounds down to 0 raw units', async () => {
    inspectMock.mockResolvedValue(safetyReport({ activeMultiplier: 2 }));
    const { status } = await quote(sellBody({ amount: '0.00000001' }));
    expect(status).toBe(400);
    expect(fakes.getOrder).not.toHaveBeenCalled();
  });

  it("rejects more decimal places than the token's decimals before reading the balance", async () => {
    inspectMock.mockResolvedValue(safetyReport({ decimals: 2 }));
    const { status } = await quote(sellBody({ amount: '1.234' }));
    expect(status).toBe(400);
    expect(fakes.getParsedTokenAccountsByOwner).not.toHaveBeenCalled();
    expect(fakes.getOrder).not.toHaveBeenCalled();
  });

  it('rejects amounts a double would round', async () => {
    inspectMock.mockResolvedValue(safetyReport({ decimals: 18 }));
    const { status, json } = await quote(sellBody({ amount: '0.29999999999999999' }));
    expect(status).toBe(400);
    expect(json.error?.message).toMatch(/significant digits/);
    expect(fakes.getOrder).not.toHaveBeenCalled();
  });

  it('maps a balance RPC failure to 502', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fakes.getParsedTokenAccountsByOwner.mockRejectedValue(new Error('rpc down'));
    const { status, json } = await quote(sellBody());
    expect(status).toBe(502);
    expect(json.error?.code).toBe('UPSTREAM_ERROR');
    expect(fakes.getOrder).not.toHaveBeenCalled();
  });
});

describe('POST /api/swap/quote: safety guard', () => {
  it.each([
    [
      'paused',
      safetyReport({ isPaused: true, canTrade: false, blockReason: 'MINT_PAUSED_BY_ISSUER' }),
    ],
    [
      'in the multiplier transition window',
      safetyReport({
        inMultiplierTransitionWindow: true,
        canTrade: false,
        blockReason: 'MULTIPLIER_TRANSITION_WINDOW',
      }),
    ],
  ])('returns 409 TRADE_BLOCKED for a mint %s, without calling Jupiter', async (_label, report) => {
    inspectMock.mockResolvedValue(report);
    for (const body of [buyBody(), sellBody()]) {
      const { status, json } = await quote(body);
      expect(status).toBe(409);
      expect(json.error?.code).toBe('TRADE_BLOCKED');
      expect(json.error?.details).toStrictEqual({ blockReason: report.blockReason });
    }
    expect(fakes.getParsedTokenAccountsByOwner).not.toHaveBeenCalled();
    expect(fakes.getOrder).not.toHaveBeenCalled();
  });

  it('runs the real guard against deps.solana and deps.now (legacy mint passes)', async () => {
    const actual = await vi.importActual<typeof SolanaModule>('@reiy/solana');
    inspectMock.mockImplementation(actual.inspectRwaMintSafety);

    const { status, json } = await quote(buyBody());

    expect(status).toBe(200);
    expect(fakes.getAccountInfo).toHaveBeenCalledTimes(1);
    expect(fakes.deps.now).toHaveBeenCalled();
    expect(json.data?.safety).toMatchObject({
      mint: RWA_MINT,
      isToken2022: false,
      decimals: 8,
      canTrade: true,
    });
  });

  it('returns 404 when the mint account does not exist', async () => {
    const actual = await vi.importActual<typeof SolanaModule>('@reiy/solana');
    inspectMock.mockImplementation(actual.inspectRwaMintSafety);
    fakes.getAccountInfo.mockResolvedValue(null as never);

    const { status, json } = await quote(buyBody());
    expect(status).toBe(404);
    expect(json.error?.code).toBe('NOT_FOUND');
    expect(fakes.getOrder).not.toHaveBeenCalled();
  });
});

describe('POST /api/swap/quote: Jupiter order', () => {
  it('returns 422 ORDER_NOT_BUILDABLE with the reason when there is no transaction', async () => {
    orderOverrides = {
      transaction: null,
      error: { code: 3, reason: 'BELOW_GASLESS_MINIMUM', message: 'too small' },
    };
    const { status, json } = await quote(buyBody());
    expect(status).toBe(422);
    expect(json.error?.code).toBe('ORDER_NOT_BUILDABLE');
    expect(json.error?.details).toStrictEqual({ reason: 'BELOW_GASLESS_MINIMUM', code: 3 });
  });

  it('returns 422 NO_QUOTE, not 502, when Jupiter answers 400 because nothing quoted', async () => {
    fakes.getOrder.mockRejectedValueOnce(
      new JupiterNoQuoteError('GET /order failed with HTTP 400: No market maker quoted this swap'),
    );
    const { status, json } = await quote(buyBody());
    expect(status).toBe(422);
    expect(json.error?.code).toBe('ORDER_NOT_BUILDABLE');
    expect(json.error?.details).toStrictEqual({ reason: 'NO_QUOTE', code: null });
  });

  it('defaults the 422 reason to UNKNOWN when the order carries no error', async () => {
    orderOverrides = { transaction: null, error: null };
    const { status, json } = await quote(buyBody());
    expect(status).toBe(422);
    expect(json.error?.details).toStrictEqual({ reason: 'UNKNOWN', code: null });
  });

  it('flags gasless when someone else pays the signature fee', async () => {
    orderOverrides = { signatureFeePayer: JUPITER_PAYER, gasless: true };
    const { json } = await quote(buyBody());
    expect(json.data?.gasless).toBe(true);
  });

  it('is not gasless when the taker pays the signature fee, even if the flag says so', async () => {
    orderOverrides = { signatureFeePayer: TAKER, gasless: true };
    const { json } = await quote(buyBody());
    expect(json.data?.gasless).toBe(false);
  });

  it('passes router, feeBps and expireAt through (JupiterZ RFQ)', async () => {
    orderOverrides = { router: 'jupiterz', feeBps: 5, expireAt: '1800000060' };
    const { json } = await quote(buyBody());
    expect(json.data).toMatchObject({ router: 'jupiterz', feeBps: 5, expireAt: '1800000060' });
  });

  it('returns 422 INSUFFICIENT_SOL_FOR_GAS when the taker pays fees and lacks SOL', async () => {
    lamports = 0;
    const { status, json } = await quote(buyBody());
    expect(status).toBe(422);
    expect(json.error?.code).toBe('ORDER_NOT_BUILDABLE');
    expect(json.error?.details).toStrictEqual({
      reason: 'INSUFFICIENT_SOL_FOR_GAS',
      code: null,
      needLamports: '5000000',
      haveLamports: '0',
    });
    expect(json).not.toHaveProperty('data');
    expect(fakes.getBalance).toHaveBeenCalledTimes(1);
    const [owner, commitment] = fakes.getBalance.mock.calls[0] as unknown as [PublicKey, string];
    expect(owner.toBase58()).toBe(TAKER);
    expect(commitment).toBe('confirmed');
  });

  it('checks SOL for a self-paid sell too', async () => {
    lamports = 4_999_999;
    const { status, json } = await quote(sellBody());
    expect(status).toBe(422);
    expect(json.error?.details).toMatchObject({
      reason: 'INSUFFICIENT_SOL_FOR_GAS',
      haveLamports: '4999999',
    });
  });

  it('returns the order when the self-paying taker holds enough SOL', async () => {
    lamports = 5_000_000;
    const { status } = await quote(buyBody());
    expect(status).toBe(200);
    expect(fakes.getBalance).toHaveBeenCalledTimes(1);
  });

  it('does not read SOL for a gasless order', async () => {
    lamports = 0;
    orderOverrides = { signatureFeePayer: JUPITER_PAYER, gasless: true };
    const { status, json } = await quote(buyBody());
    expect(status).toBe(200);
    expect(json.data?.gasless).toBe(true);
    expect(fakes.getBalance).not.toHaveBeenCalled();
  });

  it('does not read SOL when Jupiter built no transaction', async () => {
    orderOverrides = { transaction: null, error: null };
    await quote(buyBody());
    expect(fakes.getBalance).not.toHaveBeenCalled();
  });

  it('maps a SOL balance RPC failure to 502', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fakes.getBalance.mockRejectedValue(new Error('rpc down'));
    const { status, json } = await quote(buyBody());
    expect(status).toBe(502);
    expect(json.error?.code).toBe('UPSTREAM_ERROR');
  });

  it('maps a Jupiter rate limit to 429', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fakes.getOrder.mockRejectedValue(new JupiterHttpError(429, 'GET /order failed with HTTP 429'));
    const { status, json } = await quote(buyBody());
    expect(status).toBe(429);
    expect(json.error?.code).toBe('RATE_LIMITED');
  });
});

describe('POST /api/swap/quote: Ondo', () => {
  it.each([
    ['buy', { inputMint: SOLANA_USDC_MINT, outputMint: RWA_MINT, rawAmount: '2500000' }],
    ['sell', { inputMint: RWA_MINT, outputMint: SOLANA_USDC_MINT, rawAmount: '250000000' }],
  ])('routes an Ondo %s through the USDC pair', async (side, expected) => {
    const { status } = await quote(buyBody({ issuer: 'ondo', side, amount: '2.5' }));
    expect(status).toBe(200);
    expect(orderParams()).toStrictEqual({ ...expected, taker: TAKER });
  });
});

describe('POST /api/swap/quote: issuer', () => {
  it('applies the Ondo rule for the CoinGecko id ondo-tokenized-assets', async () => {
    const { status } = await quote(buyBody({ issuer: 'ondo-tokenized-assets', amount: '2.5' }));
    expect(status).toBe(200);
    expect(orderParams()).toStrictEqual({
      inputMint: SOLANA_USDC_MINT,
      outputMint: RWA_MINT,
      rawAmount: '2500000',
      taker: TAKER,
    });
  });

  it.each(['xstocks-ecosystem', 'backpack-securities-ecosystem', 'securitize-ecosystem'])(
    'quotes a token of the issuer %s',
    async (issuer) => {
      const { status } = await quote(buyBody({ issuer, amount: '25' }));
      expect(status).toBe(200);
      expect(orderParams().rawAmount).toBe('25000000');
    },
  );
});

describe('POST /api/swap/quote: body validation', () => {
  const withoutIssuer = Object.fromEntries(
    Object.entries(buyBody()).filter(([key]) => key !== 'issuer'),
  );

  it.each([
    ['an extra key', buyBody({ slippageBps: 50 })],
    ['a missing issuer', withoutIssuer],
    ['an empty body', {}],
    ['an array body', [buyBody()]],
    ['a null body', null],
    ['a malformed issuer', buyBody({ issuer: 'Backed Finance' })],
    ['an empty issuer', buyBody({ issuer: '' })],
    ['a numeric issuer', buyBody({ issuer: 7 })],
    ['an unknown side', buyBody({ side: 'short' })],
    ['a numeric amount', buyBody({ amount: 25 })],
    ['an exponent amount', buyBody({ amount: '1e6' })],
    ['a negative amount', buyBody({ amount: '-1' })],
    ['a signed amount', buyBody({ amount: '+1' })],
    ['a zero amount', buyBody({ amount: '0' })],
    ['a zero decimal amount', buyBody({ amount: '0.000' })],
    ['a trailing dot', buyBody({ amount: '1.' })],
    ['a leading dot', buyBody({ amount: '.5' })],
    ['a comma', buyBody({ amount: '1,5' })],
    ['spaces', buyBody({ amount: ' 1' })],
    ['a huge amount string', buyBody({ amount: '1'.repeat(100) })],
    ['an invalid mint', buyBody({ rwaMint: 'not-a-mint' })],
    ['a short base58 mint', buyBody({ rwaMint: '1111' })],
    ['the USDC mint as rwaMint', buyBody({ rwaMint: SOLANA_USDC_MINT })],
    ['an invalid taker', buyBody({ taker: 'z'.repeat(32) })],
    ['a numeric taker', buyBody({ taker: 1 })],
  ])('returns 400 for %s, before any RPC or Jupiter call', async (_label, body) => {
    const { status, json } = await quote(body);
    expect(status).toBe(400);
    expect(json.error?.code).toBe('BAD_REQUEST');
    expect(inspectMock).not.toHaveBeenCalled();
    expect(fakes.getAccountInfo).not.toHaveBeenCalled();
    expect(fakes.getOrder).not.toHaveBeenCalled();
  });

  it.each(['{not json', '', 'undefined'])('returns 400 for the non-JSON body %j', async (raw) => {
    const { status, json } = await quote(raw);
    expect(status).toBe(400);
    expect(json.error?.code).toBe('BAD_REQUEST');
    expect(fakes.getOrder).not.toHaveBeenCalled();
  });
});
