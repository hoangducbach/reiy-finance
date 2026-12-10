/**
 * Jupiter Swap API V2 mock, mounted under /jupiter/swap/v2.
 * Shapes follow packages/jupiter/src/types.ts and the parsing in packages/jupiter/src/client.ts.
 */
import {
  COMMAND_FEED_TOKENS,
  USDC_MINT,
  XSTOCK_MINT,
  PAUSED_MINT,
  catalog,
  solana,
} from './fixtures.mjs';
import { HttpError, isBase58Address, tryParseJson } from './http.mjs';

const GASLESS_MINIMUM_RAW = BigInt(catalog.jupiter.usdcGaslessMinimumRaw);
const FAIL_PREFIX = catalog.jupiter.failingRequestIdPrefix;

/** Params that switch Jupiter out of automatic (gasless) mode: decision A forbids them. */
const FORBIDDEN_ORDER_PARAMS = ['referralAccount', 'referralFee', 'slippageBps'];

/** Router names `excludeRouters` accepts (openapi-spec/swap/v2/swap.yaml in jup-ag/docs). */
const ROUTERS = ['metis', 'jupiterz', 'dflow', 'okx'];

/** Parses the comma-separated `excludeRouters` param; unknown names are a 400. */
function parseExcludedRouters(searchParams) {
  const value = searchParams.get('excludeRouters');
  if (value === null) return [];
  const routers = value.split(',');
  const unknown = routers.filter((router) => !ROUTERS.includes(router));
  if (unknown.length > 0) {
    throw new HttpError(400, { error: `unknown excludeRouters: ${unknown.join(', ')}` });
  }
  return routers;
}

/** USD price and decimals per mint, used to make in/out amounts plausible. */
const tokens = {
  [USDC_MINT]: { decimals: 6, priceUsd: 1 },
  [XSTOCK_MINT]: { decimals: 8, priceUsd: Number(catalog.prices.xstock) },
  [PAUSED_MINT]: { decimals: 8, priceUsd: Number(catalog.prices.paused) },
  ...Object.fromEntries(
    COMMAND_FEED_TOKENS.map((token) => [
      token.mint,
      { decimals: 8, priceUsd: Number(token.price) },
    ]),
  ),
};
const DEFAULT_TOKEN = { decimals: 6, priceUsd: 1 };

/** Converts a raw input amount to a raw output amount at the fixture prices (rounded down). */
function quoteOut(inputMint, outputMint, rawAmount) {
  const input = tokens[inputMint] ?? DEFAULT_TOKEN;
  const output = tokens[outputMint] ?? DEFAULT_TOKEN;
  // Prices in micro-dollars keep the math in integers.
  const inPrice = BigInt(Math.round(input.priceUsd * 1e6));
  const outPrice = BigInt(Math.round(output.priceUsd * 1e6));
  const numerator = rawAmount * inPrice * 10n ** BigInt(output.decimals);
  const denominator = outPrice * 10n ** BigInt(input.decimals);
  return (numerator / denominator).toString();
}

let orderCounter = 0;

function handleOrder(searchParams) {
  const forbidden = FORBIDDEN_ORDER_PARAMS.filter((name) => searchParams.has(name));
  if (forbidden.length > 0) {
    // Real Jupiter accepts these, but they disable automatic gasless. Fail loudly instead so the
    // e2e suite catches a regression of the MVP decision (referral off, automatic slippage).
    throw new HttpError(400, {
      error: `e2e mock: forbidden /order params sent: ${forbidden.join(', ')}`,
    });
  }
  const inputMint = searchParams.get('inputMint');
  const outputMint = searchParams.get('outputMint');
  const amount = searchParams.get('amount');
  const taker = searchParams.get('taker');
  if (!isBase58Address(inputMint) || !isBase58Address(outputMint)) {
    throw new HttpError(400, { error: 'inputMint and outputMint must be valid mints' });
  }
  if (inputMint === outputMint) {
    throw new HttpError(400, { error: 'inputMint and outputMint must differ' });
  }
  if (typeof amount !== 'string' || !/^[1-9][0-9]*$/.test(amount)) {
    throw new HttpError(400, { error: 'amount must be a positive integer' });
  }
  if (taker !== null && !isBase58Address(taker)) {
    throw new HttpError(400, { error: 'taker must be a valid address' });
  }
  const excludedRouters = parseExcludedRouters(searchParams);

  orderCounter += 1;
  const rawAmount = BigInt(amount);
  const outAmount = quoteOut(inputMint, outputMint, rawAmount);
  const common = {
    mode: excludedRouters.length > 0 ? 'manual' : 'ultra',
    inputMint,
    outputMint,
    inAmount: amount,
    outAmount,
    otherAmountThreshold: ((BigInt(outAmount) * 995n) / 1000n).toString(),
    swapMode: 'ExactIn',
    slippageBps: 50,
    priceImpact: -0.01,
    routePlan: [
      {
        percent: 100,
        bps: 10_000,
        swapInfo: {
          ammKey: solana.wallets.gaslessSponsor,
          label: 'E2E AMM',
          inputMint,
          outputMint,
        },
      },
    ],
    router: 'metis',
    swapType: 'aggregator',
    requestId: `e2e-order-${orderCounter}`,
    taker,
    feeMint: inputMint,
    feeBps: 10,
    platformFee: { amount: '0', feeBps: 0, feeMint: inputMint },
    totalTime: 42,
  };

  // The SOL payer holds SOL, so automatic gasless does not fire. With JupiterZ excluded no market
  // maker co-signs either: Metis builds a transaction the taker alone signs and pays for.
  if (taker === solana.wallets.solPayer && excludedRouters.includes('jupiterz')) {
    return {
      status: 200,
      body: {
        ...common,
        transaction: solana.selfPaidSwapTransactionBase64,
        transactionVersion: 0,
        lastValidBlockHeight: '312345678',
        gasless: false,
        signatureFeePayer: taker,
        signatureFeeLamports: 5000,
        prioritizationFeePayer: taker,
        prioritizationFeeLamports: 10_000,
        rentFeePayer: taker,
        rentFeeLamports: 2_039_280,
        referralAccount: null,
      },
    };
  }

  // The low-SOL wallet gets an order it pays fees for itself, although it holds only 0.001 SOL:
  // the BFF must answer INSUFFICIENT_SOL_FOR_GAS instead of handing it to the wallet.
  if (taker === solana.wallets.lowSol) {
    return {
      status: 200,
      body: {
        ...common,
        transaction: solana.lowSolSwapTransactionBase64,
        transactionVersion: 0,
        lastValidBlockHeight: '312345678',
        gasless: false,
        signatureFeePayer: taker,
        signatureFeeLamports: 5000,
        prioritizationFeePayer: taker,
        prioritizationFeeLamports: 10_000,
        rentFeePayer: taker,
        rentFeeLamports: 2_039_280,
        referralAccount: null,
      },
    };
  }

  // Below the gasless minimum for a USDC-only taker: quoted, but no transaction.
  if (taker !== null && inputMint === USDC_MINT && rawAmount < GASLESS_MINIMUM_RAW) {
    return {
      status: 200,
      body: {
        ...common,
        transaction: '',
        gasless: false,
        errorCode: 3,
        errorMessage: 'Minimum $10 for gasless',
      },
    };
  }

  // Every other taker is treated as USDC-only: automatic gasless, sponsor co-signs at /execute.
  return {
    status: 200,
    body: {
      ...common,
      transaction: taker === null ? '' : solana.swapTransactionBase64,
      transactionVersion: 0,
      lastValidBlockHeight: '312345678',
      expireAt: '1765294260',
      gasless: true,
      // Gasless: the sponsor pays the signature fee, so signatureFeePayer !== taker.
      signatureFeePayer: solana.wallets.gaslessSponsor,
      signatureFeeLamports: 5000,
      prioritizationFeePayer: solana.wallets.gaslessSponsor,
      prioritizationFeeLamports: 10_000,
      rentFeePayer: solana.wallets.gaslessSponsor,
      rentFeeLamports: 0,
      referralAccount: null,
    },
  };
}

function handleExecute(rawBody) {
  const body = tryParseJson(rawBody);
  if (
    typeof body !== 'object' ||
    body === null ||
    typeof body.signedTransaction !== 'string' ||
    body.signedTransaction === '' ||
    typeof body.requestId !== 'string' ||
    body.requestId === ''
  ) {
    throw new HttpError(400, { error: 'signedTransaction and requestId are required', code: -2 });
  }
  if (body.requestId.startsWith(FAIL_PREFIX)) {
    return {
      status: 200,
      body: {
        status: 'Failed',
        code: -1005,
        error: 'Transaction expired before it landed',
        signature: solana.executeSignature,
        slot: '0',
      },
    };
  }
  return {
    status: 200,
    body: {
      status: 'Success',
      code: 0,
      signature: solana.executeSignature,
      slot: '312345679',
      totalInputAmount: '25000000',
      totalOutputAmount: '13780000',
      inputAmountResult: '25000000',
      outputAmountResult: '13780000',
      swapEvents: [],
    },
  };
}

/**
 * @param {{ method: string, path: string, searchParams: URLSearchParams, rawBody: string }} request
 * @returns {{ status: number, body: unknown }}
 */
export function handleJupiter({ method, path, searchParams, rawBody }) {
  if (path === '/order') {
    if (method !== 'GET') throw new HttpError(405, { error: 'method not allowed' });
    return handleOrder(searchParams);
  }
  if (path === '/execute') {
    if (method !== 'POST') throw new HttpError(405, { error: 'method not allowed' });
    return handleExecute(rawBody);
  }
  throw new HttpError(404, { error: `no route ${path}` });
}
