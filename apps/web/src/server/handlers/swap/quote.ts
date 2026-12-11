import {
  ISSUER_ID_PATTERN,
  SOLANA_USDC_MINT,
  computeSafeSellRawAmount,
  enforceIssuerPairConstraints,
  resolveIssuer,
} from '@reiy/core';
import type { Issuer, TokenSafetyReport, TradeBlockReason } from '@reiy/core';
import { isGaslessOrder } from '@reiy/jupiter';
import { JupiterNoQuoteError } from '@reiy/jupiter';
import type { JupiterOrder, JupiterOrderErrorReason } from '@reiy/jupiter';
import { inspectRwaMintSafety } from '@reiy/solana';
import { z } from 'zod';
import type { ServerDeps } from '@/server/deps';
import { ApiError } from '@/server/http';
import { getLamportBalance, getTokenRawBalance } from '@/server/solana/token-balance';
import {
  DECIMAL_AMOUNT,
  U64_MAX,
  USDC_DECIMALS,
  decimalToRawUnits,
  fractionDigits,
  isExactAsNumber,
} from './amount';
import { noStoreDataResponse, parseJsonBody, solanaAddress } from './shared';

export type SwapQuoteDeps = Pick<ServerDeps, 'solana' | 'jupiter' | 'now'>;

/** Long enough for any real amount, short enough to keep bigint and regex work trivial. */
const MAX_AMOUNT_LENGTH = 64;

export const swapQuoteBodySchema = z.strictObject({
  // A CoinGecko issuer id (`solanaTokens[].issuer_details.id`) or a short name such as `ondo`.
  issuer: z
    .string()
    .regex(ISSUER_ID_PATTERN, 'must be a CoinGecko issuer id such as "xstocks-ecosystem"')
    .transform(resolveIssuer),
  side: z.enum(['buy', 'sell']),
  rwaMint: solanaAddress.refine((mint) => mint !== SOLANA_USDC_MINT, 'must not be the USDC mint'),
  amount: z
    .string()
    .max(MAX_AMOUNT_LENGTH)
    .regex(DECIMAL_AMOUNT, 'must be a decimal string such as "25" or "0.5"')
    .refine((amount) => /[1-9]/.test(amount), 'must be greater than 0'),
  taker: solanaAddress,
});

export type SwapQuoteBody = z.output<typeof swapQuoteBodySchema>;

const BLOCK_MESSAGES: Record<TradeBlockReason, string> = {
  MINT_PAUSED_BY_ISSUER: 'The issuer has paused this token, so it cannot be traded',
  MULTIPLIER_TRANSITION_WINDOW:
    'Trading is locked around a scheduled change of the token multiplier',
};

/**
 * SOL a taker must hold when it pays its own fees (a non-gasless order): 0.005 SOL. It covers the
 * 5,000-lamport signature fee, a priority fee (well under 0.0001 SOL in practice) and the rent of
 * the token accounts the swap may create for the output token: about 0.00204 SOL for a plain
 * SPL account and a little more for a Token-2022 account with extensions. Below it the wallet
 * can only show a generic simulation failure, so the BFF answers in plain words instead.
 */
export const MIN_SOL_FOR_FEES_LAMPORTS = 5_000_000n;

const ORDER_ERROR_MESSAGES: Record<JupiterOrderErrorReason, string> = {
  INSUFFICIENT_FUNDS: 'The wallet does not hold enough of the input token',
  INSUFFICIENT_SOL_FOR_GAS: 'The wallet does not hold enough SOL to pay the network fee',
  BELOW_GASLESS_MINIMUM: 'The amount is below the minimum for a gasless swap',
  MISSING_TOKEN_ACCOUNT: 'The wallet has no token account for the input token',
  QUOTE_NOT_BUILDABLE: 'No transaction could be built for this quote',
  NO_QUOTE: 'No market maker or route quoted this swap right now',
  UNKNOWN: 'No transaction could be built for this quote',
};

function badRequest(message: string): ApiError {
  return new ApiError(400, 'BAD_REQUEST', message);
}

/** Buy: `amount` is USDC, converted exactly (no floats). Checked before any RPC call. */
export function buyRawAmount(amount: string): bigint {
  if (fractionDigits(amount) > USDC_DECIMALS) {
    throw badRequest(`amount has more than ${USDC_DECIMALS} decimal places (USDC)`);
  }
  const raw = decimalToRawUnits(amount, USDC_DECIMALS);
  if (raw > U64_MAX) throw badRequest('amount is too large');
  return raw;
}

/**
 * `422 ORDER_NOT_BUILDABLE` with reason `INSUFFICIENT_FUNDS`, raised before any Jupiter call.
 * `needRaw` is `null` for sells: they are capped at the balance, so only an empty one fails.
 */
function insufficientFundsError(mint: string, needRaw: bigint | null, haveRaw: bigint): ApiError {
  return new ApiError(422, 'ORDER_NOT_BUILDABLE', ORDER_ERROR_MESSAGES.INSUFFICIENT_FUNDS, {
    reason: 'INSUFFICIENT_FUNDS' satisfies JupiterOrderErrorReason,
    code: null,
    mint,
    needRaw: needRaw === null ? null : needRaw.toString(),
    haveRaw: haveRaw.toString(),
  });
}

/**
 * Buy: the taker's USDC associated token account (the account Jupiter spends from) must hold at
 * least `needRaw`. One RPC read. Jupiter may still build a transaction for an empty wallet, which
 * the wallet can only report as a failed simulation, so this runs before `/order`.
 *
 * @throws ApiError 422 `INSUFFICIENT_FUNDS` when the ATA is missing, frozen or holds less.
 */
export async function assertUsdcBalance(
  deps: Pick<SwapQuoteDeps, 'solana'>,
  taker: string,
  needRaw: bigint,
): Promise<void> {
  const haveRaw = await getTokenRawBalance(deps.solana, taker, SOLANA_USDC_MINT, {
    isToken2022: false,
  });
  if (haveRaw < needRaw) throw insufficientFundsError(SOLANA_USDC_MINT, needRaw, haveRaw);
}

/**
 * Raw balance of the taker's associated token account, the only account Jupiter sells from.
 *
 * @throws ApiError 422 `INSUFFICIENT_FUNDS` when it is zero.
 */
export async function heldRawBalance(
  deps: Pick<SwapQuoteDeps, 'solana'>,
  taker: string,
  rwaMint: string,
  safety: Pick<TokenSafetyReport, 'isToken2022'>,
): Promise<bigint> {
  const rawBalance = await getTokenRawBalance(deps.solana, taker, rwaMint, {
    isToken2022: safety.isToken2022,
  });
  if (rawBalance === 0n) throw insufficientFundsError(rwaMint, null, 0n);
  return rawBalance;
}

/**
 * Sell: `amount` is in displayed RWA units. The raw amount is derived from the live on-chain
 * balance and the active Scaled UI multiplier, rounded down and capped at the raw balance
 * (spec §2.2), so the order can never ask for more than the wallet holds.
 */
export async function sellRawAmount(
  deps: Pick<SwapQuoteDeps, 'solana'>,
  body: Pick<SwapQuoteBody, 'amount' | 'taker' | 'rwaMint'>,
  safety: TokenSafetyReport,
): Promise<bigint> {
  if (fractionDigits(body.amount) > safety.decimals) {
    throw badRequest(`amount has more than ${safety.decimals} decimal places`);
  }
  // computeSafeSellRawAmount takes a number; refuse amounts a double would round (up or down).
  if (!isExactAsNumber(body.amount)) {
    throw badRequest('amount has too many significant digits');
  }

  const rawBalance = await heldRawBalance(deps, body.taker, body.rwaMint, safety);
  const raw = computeSafeSellRawAmount({
    desiredUiAmount: Number(body.amount),
    rawBalance,
    decimals: safety.decimals,
    activeMultiplier: safety.activeMultiplier,
  });
  if (raw === 0n) {
    throw badRequest('amount is below the smallest unit of this token');
  }
  return raw;
}

/** `409 TRADE_BLOCKED` unless the Token2022SafetyGuard allows trading. */
export function assertTradable(safety: TokenSafetyReport): void {
  if (safety.canTrade) return;
  const message =
    safety.blockReason !== undefined
      ? BLOCK_MESSAGES[safety.blockReason]
      : 'This token cannot be traded right now';
  throw new ApiError(409, 'TRADE_BLOCKED', message, { blockReason: safety.blockReason });
}

export interface SwapOrderRequest {
  issuer: Issuer;
  side: 'buy' | 'sell';
  rwaMint: string;
  rawAmount: bigint;
  taker: string;
}

/**
 * Asks Jupiter `/order` for one side of a USDC pair after `enforceIssuerPairConstraints`. The
 * order may carry no transaction; see {@link orderNotBuildableError}.
 */
export async function requestSwapOrder(
  deps: Pick<SwapQuoteDeps, 'jupiter'>,
  request: SwapOrderRequest,
): Promise<JupiterOrder> {
  const params = enforceIssuerPairConstraints({
    issuer: request.issuer,
    inputMint: request.side === 'buy' ? SOLANA_USDC_MINT : request.rwaMint,
    outputMint: request.side === 'buy' ? request.rwaMint : SOLANA_USDC_MINT,
    rawAmount: request.rawAmount.toString(),
    takerAddress: request.taker,
  });

  // No slippageBps (nor any other optional param): it would switch Jupiter to manual mode and
  // turn off automatic slippage and gasless (spec §4.2).
  return deps.jupiter
    .getOrder({
      inputMint: params.inputMint,
      outputMint: params.outputMint,
      rawAmount: params.rawAmount,
      taker: params.takerAddress,
    })
    .catch((error: unknown) => {
      // Nothing quoted is a market state the user can act on (try later), not a 502.
      if (error instanceof JupiterNoQuoteError) {
        throw new ApiError(422, 'ORDER_NOT_BUILDABLE', ORDER_ERROR_MESSAGES.NO_QUOTE, {
          reason: 'NO_QUOTE' satisfies JupiterOrderErrorReason,
          code: null,
        });
      }
      throw error;
    });
}

/** `422 ORDER_NOT_BUILDABLE` for an order Jupiter quoted without a transaction. */
export function orderNotBuildableError(order: JupiterOrder): ApiError {
  const reason = order.error?.reason ?? 'UNKNOWN';
  return new ApiError(422, 'ORDER_NOT_BUILDABLE', ORDER_ERROR_MESSAGES[reason], {
    reason,
    code: order.error?.code ?? null,
  });
}

/**
 * A built order the taker pays fees for (not gasless) needs {@link MIN_SOL_FOR_FEES_LAMPORTS} in
 * the wallet. One `getBalance` call, only for such orders; gasless orders and orders without a
 * transaction cost no RPC call.
 *
 * @throws ApiError 422 `INSUFFICIENT_SOL_FOR_GAS` when the taker holds less.
 */
export async function assertCanPayFees(
  deps: Pick<SwapQuoteDeps, 'solana'>,
  order: JupiterOrder,
  taker: string,
): Promise<void> {
  if (order.transaction === null || isGaslessOrder(order, taker)) return;
  const haveLamports = await getLamportBalance(deps.solana, taker);
  if (haveLamports >= MIN_SOL_FOR_FEES_LAMPORTS) return;
  throw new ApiError(422, 'ORDER_NOT_BUILDABLE', ORDER_ERROR_MESSAGES.INSUFFICIENT_SOL_FOR_GAS, {
    reason: 'INSUFFICIENT_SOL_FOR_GAS' satisfies JupiterOrderErrorReason,
    code: null,
    needLamports: MIN_SOL_FOR_FEES_LAMPORTS.toString(),
    haveLamports: haveLamports.toString(),
  });
}

/** The `POST /api/swap/quote` body. */
export interface SwapQuoteData {
  requestId: string;
  transaction: string;
  inAmount: string;
  outAmount: string;
  gasless: boolean;
  router: string | null;
  feeBps: number | null;
  expireAt: string | null;
  safety: TokenSafetyReport;
}

/** @throws ApiError 422 when the order has no transaction. */
export function swapQuoteData(
  order: JupiterOrder,
  taker: string,
  safety: TokenSafetyReport,
): SwapQuoteData {
  if (order.transaction === null) throw orderNotBuildableError(order);
  return {
    requestId: order.requestId,
    transaction: order.transaction,
    inAmount: order.inAmount,
    outAmount: order.outAmount,
    gasless: isGaslessOrder(order, taker),
    router: order.router,
    feeBps: order.feeBps,
    expireAt: order.expireAt,
    safety,
  };
}

/**
 * `POST /api/swap/quote`: runs the Token2022SafetyGuard, computes the raw amount, checks that the
 * wallet can pay for it (USDC for buys, the RWA balance for sells), asks Jupiter `/order` for an
 * unsigned transaction and, when the taker pays its own fees, checks its SOL. See API.md, "Swap".
 */
export async function handleSwapQuote(request: Request, deps: SwapQuoteDeps): Promise<Response> {
  const body = await parseJsonBody(request, swapQuoteBodySchema);
  const buy = body.side === 'buy' ? buyRawAmount(body.amount) : null;

  const safety = await inspectRwaMintSafety(deps.solana, body.rwaMint, deps.now);
  assertTradable(safety);

  if (buy !== null) await assertUsdcBalance(deps, body.taker, buy);
  const rawAmount = buy ?? (await sellRawAmount(deps, body, safety));
  const order = await requestSwapOrder(deps, {
    issuer: body.issuer,
    side: body.side,
    rwaMint: body.rwaMint,
    rawAmount,
    taker: body.taker,
  });
  const data = swapQuoteData(order, body.taker, safety);
  await assertCanPayFees(deps, order, body.taker);
  return noStoreDataResponse(data);
}
