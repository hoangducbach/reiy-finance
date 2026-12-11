import { getSolanaTokens } from '@reiy/coingecko';
import type { CoinGeckoClient, RwaDetail, SolanaRwaToken } from '@reiy/coingecko';
import {
  SOLANA_USDC_MINT,
  UpstreamError,
  displayTokenSymbol,
  enforceIssuerPairConstraints,
} from '@reiy/core';
import type { TokenSafetyReport, TradeBlockReason } from '@reiy/core';
import { JupiterHttpError, JupiterNoQuoteError } from '@reiy/jupiter';
import type {
  JupiterClient,
  JupiterOrder,
  JupiterOrderErrorReason,
  JupiterRouter,
} from '@reiy/jupiter';
import { inspectRwaMintSafety, parseMintAddress } from '@reiy/solana';
import type { MintAccountReader } from '@reiy/solana';
import type { ActionGetResponse, ActionPostResponse, LinkedAction } from '@solana/actions';
import { PublicKey } from '@solana/web3.js';
import { ApiError } from '@/server/http';
import { TransactionDecodeError, requiredSigners } from '@/server/solana/transaction';
import {
  MAX_ACTION_USDC_AMOUNT,
  USDC_AMOUNT_INPUT_PATTERN,
  formatUsdcAmount,
  parseUsdcAmount,
} from './amount';
import { actionJsonResponse } from './http';

/** What the Actions handlers use from `ServerDeps`, so tests can pass small fakes. */
export interface ActionsDeps {
  coingecko: Pick<CoinGeckoClient, 'rwaDetail'>;
  jupiter: Pick<JupiterClient, 'getOrder'>;
  solana: MintAccountReader;
  /** Milliseconds since the epoch. */
  now: () => number;
}

export interface RwaActionParams {
  assetId: string;
}

/** Quick-buy buttons in USDC (spec §5.2). */
export const PRESET_USDC_AMOUNTS = [25, 100, 500] as const;

/** Name of the custom amount input; also the POST query parameter. */
export const AMOUNT_PARAM = 'amount';

/**
 * JupiterZ (RFQ) quotes always need the market maker's signature, added at Jupiter `/execute`.
 * A blink wallet sends the transaction itself and never calls `/execute`, so RFQ is excluded.
 */
export const BLINK_EXCLUDED_ROUTERS: readonly JupiterRouter[] = ['jupiterz'];

/** Shown when the order needs a co-signer (Jupiter's gas sponsor) that only `/execute` adds. */
export const IN_APP_ONLY_MESSAGE = 'This order is gas-free and must be completed in Reiy.';

/** CoinGecko RWA ids are slugs such as `nvidia` or `spdr-s-p-500-etf`. */
const ASSET_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,199}$/i;

const BLOCK_MESSAGES: Readonly<Record<TradeBlockReason, string>> = {
  MINT_PAUSED_BY_ISSUER: 'Trading is paused by the issuer of this token.',
  MULTIPLIER_TRANSITION_WINDOW:
    'Trading is locked for 15 minutes around a scheduled multiplier change (corporate action). Try again later.',
};

const ORDER_ERROR_MESSAGES: Readonly<Record<JupiterOrderErrorReason, string | null>> = {
  INSUFFICIENT_FUNDS: 'Not enough USDC in this wallet for this amount.',
  INSUFFICIENT_SOL_FOR_GAS: 'Not enough SOL in this wallet to pay the network fees.',
  BELOW_GASLESS_MINIMUM:
    'This amount is below the gasless minimum. Increase the amount or add SOL for network fees.',
  MISSING_TOKEN_ACCOUNT: 'This wallet is missing a token account the swap needs.',
  QUOTE_NOT_BUILDABLE: null,
  NO_QUOTE: 'No market maker or route quoted this swap right now. Try again later.',
  UNKNOWN: null,
};

function parseAssetId(value: string): string {
  if (!ASSET_ID_PATTERN.test(value)) {
    throw new ApiError(400, 'BAD_REQUEST', 'Invalid asset id: expected an id such as "nvidia"');
  }
  return value;
}

/** Reads `?mint=`. A malformed address throws InvalidMintAddressError (400). */
function requireMint(url: URL): string {
  const mint = url.searchParams.get('mint');
  if (!mint) {
    throw new ApiError(400, 'BAD_REQUEST', 'Missing mint query parameter');
  }
  return parseMintAddress(mint).toBase58();
}

/**
 * Loads the RWA and the Solana token for `mint`. Only mints listed for the asset are accepted, so
 * nobody can build a Blink for an arbitrary token under our domain.
 */
async function loadAssetToken(
  deps: ActionsDeps,
  assetId: string,
  mint: string,
): Promise<{ detail: RwaDetail; token: SolanaRwaToken }> {
  let detail: RwaDetail;
  try {
    detail = await deps.coingecko.rwaDetail(assetId);
  } catch (error) {
    if (error instanceof UpstreamError && error.status === 404) {
      throw new ApiError(404, 'NOT_FOUND', `Unknown RWA asset: ${assetId}`);
    }
    throw error;
  }
  const token = getSolanaTokens(detail).find((candidate) => candidate.solanaMint === mint);
  if (!token) {
    throw new ApiError(400, 'BAD_REQUEST', `Mint ${mint} is not a Solana token of ${assetId}`);
  }
  return { detail, token };
}

function blockMessage(safety: TokenSafetyReport): string {
  return safety.blockReason !== undefined
    ? BLOCK_MESSAGES[safety.blockReason]
    : 'Trading is currently unavailable for this token.';
}

function tokenSymbol(detail: RwaDetail, token: SolanaRwaToken): string {
  const symbol = token.symbol?.trim();
  return symbol
    ? displayTokenSymbol(symbol, token.issuer_details?.id ?? null)
    : detail.symbol.toUpperCase();
}

function orderErrorMessage(order: JupiterOrder): string {
  const known = order.error ? ORDER_ERROR_MESSAGES[order.error.reason] : null;
  if (known) return known;
  const upstream = order.error?.message.trim();
  return upstream
    ? `Jupiter could not build this swap: ${upstream}`
    : 'Jupiter could not build this swap. Try another amount.';
}

/** Validates the POST body `{ account }` and returns the canonical base58 address. */
async function readAccount(request: Request): Promise<string> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new ApiError(400, 'BAD_REQUEST', 'Body must be JSON with an "account" field');
  }
  const account =
    body !== null && typeof body === 'object' ? (body as { account?: unknown }).account : undefined;
  if (typeof account !== 'string' || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(account)) {
    throw new ApiError(400, 'BAD_REQUEST', 'Invalid account: expected a base58 Solana address');
  }
  try {
    return new PublicKey(account).toBase58();
  } catch {
    throw new ApiError(400, 'BAD_REQUEST', 'Invalid account: expected a base58 Solana address');
  }
}

/**
 * Signers of the order's transaction. A transaction that does not decode is an upstream fault
 * (502), never something to hand to a wallet.
 */
function orderSigners(transaction: string): string[] {
  try {
    return requiredSigners(transaction);
  } catch (error) {
    if (error instanceof TransactionDecodeError) {
      const message = `GET /order returned an undecodable transaction: ${error.message}`;
      throw new JupiterHttpError(200, message, null, null, { cause: error });
    }
    throw error;
  }
}

/**
 * The Command Deck with this token's asset sheet open, for orders a blink wallet cannot complete.
 * The sheet reads `asset` and `mint` from the URL; `amount` records what the Blink asked for.
 */
function inAppBuyUrl(origin: string, assetId: string, mint: string, amount: string): string {
  const query = new URLSearchParams({ asset: assetId, mint, [AMOUNT_PARAM]: amount });
  return `${origin}/app?${query.toString()}`;
}

function postHref(origin: string, assetId: string, mint: string, amount: string): string {
  // `amount` may be the `{amount}` template, whose braces must stay unencoded for blink clients.
  return `${origin}/api/actions/rwa/${encodeURIComponent(assetId)}?mint=${encodeURIComponent(mint)}&${AMOUNT_PARAM}=${amount}`;
}

/**
 * `GET /api/actions/rwa/{assetId}?mint={MINT}`: Blink metadata with quick-buy buttons. A mint the
 * safety guard blocks returns `disabled: true` with the reason in `error.message`.
 */
export async function getRwaAction(
  request: Request,
  params: RwaActionParams,
  deps: ActionsDeps,
): Promise<Response> {
  const url = new URL(request.url);
  const assetId = parseAssetId(params.assetId);
  const mint = requireMint(url);
  const { detail, token } = await loadAssetToken(deps, assetId, mint);
  const safety = await inspectRwaMintSafety(deps.solana, mint, deps.now);

  const symbol = tokenSymbol(detail, token);
  const issuer = token.issuer_details?.name?.trim();
  const icon =
    detail.image.large ?? detail.image.small ?? detail.image.thumb ?? `${url.origin}/globe.svg`;

  const actions: LinkedAction[] = [
    ...PRESET_USDC_AMOUNTS.map((amount): LinkedAction => ({
      type: 'transaction',
      label: `Buy $${amount}`,
      href: postHref(url.origin, assetId, mint, String(amount)),
    })),
    {
      type: 'transaction',
      label: `Buy ${symbol}`,
      href: postHref(url.origin, assetId, mint, `{${AMOUNT_PARAM}}`),
      parameters: [
        {
          type: 'number',
          name: AMOUNT_PARAM,
          label: 'Amount in USDC',
          required: true,
          max: MAX_ACTION_USDC_AMOUNT,
          pattern: USDC_AMOUNT_INPUT_PATTERN,
          patternDescription: `A USDC amount above 0 and up to ${MAX_ACTION_USDC_AMOUNT}, with at most 6 decimals`,
        },
      ],
    },
  ];

  const body: ActionGetResponse = {
    type: 'action',
    icon,
    title: `${token.name?.trim() || detail.name} (${symbol})`,
    description: [
      `Buy ${symbol}, tokenized ${detail.name}, with USDC on Solana.`,
      issuer ? `Issued by ${issuer}.` : null,
      'Not available to US persons.',
    ]
      .filter((part): part is string => part !== null)
      .join(' '),
    label: `Buy ${symbol}`,
    links: { actions },
  };
  if (!safety.canTrade) {
    body.disabled = true;
    body.error = { message: blockMessage(safety) };
  }
  return actionJsonResponse(body);
}

/**
 * `POST /api/actions/rwa/{assetId}?mint={MINT}&amount={USDC}` with `{ account }`: builds an
 * unsigned Jupiter buy (USDC → mint) for the account to sign and send in the blink. When the order
 * needs a second signer (gasless sponsor), answers with an `external-link` to the same buy in the
 * Reiy app instead.
 */
export async function postRwaAction(
  request: Request,
  params: RwaActionParams,
  deps: ActionsDeps,
): Promise<Response> {
  const url = new URL(request.url);
  const assetId = parseAssetId(params.assetId);
  const mint = requireMint(url);
  const rawAmount = parseUsdcAmount(url.searchParams.get(AMOUNT_PARAM));
  const account = await readAccount(request);

  const { detail, token } = await loadAssetToken(deps, assetId, mint);
  const safety = await inspectRwaMintSafety(deps.solana, mint, deps.now);
  if (!safety.canTrade) {
    throw new ApiError(403, 'TRADE_BLOCKED', blockMessage(safety));
  }

  // Blinks only buy with USDC, so the input is always SOLANA_USDC_MINT. The strictest issuer rule
  // (Ondo: one side must be USDC, sides must differ) is checked for every issuer as a guard.
  const swap = enforceIssuerPairConstraints({
    issuer: 'ondo',
    inputMint: SOLANA_USDC_MINT,
    outputMint: mint,
    rawAmount: rawAmount.toString(),
    takerAddress: account,
  });

  // No slippageBps: Jupiter picks slippage automatically. No JupiterZ: see BLINK_EXCLUDED_ROUTERS.
  const order = await deps.jupiter
    .getOrder({
      inputMint: swap.inputMint,
      outputMint: swap.outputMint,
      rawAmount: swap.rawAmount,
      taker: swap.takerAddress,
      excludeRouters: BLINK_EXCLUDED_ROUTERS,
    })
    .catch((error: unknown) => {
      if (error instanceof JupiterNoQuoteError) {
        throw new ApiError(422, 'ORDER_NOT_BUILDABLE', ORDER_ERROR_MESSAGES.NO_QUOTE as string);
      }
      throw error;
    });
  if (order.transaction === null) {
    throw new ApiError(422, 'ORDER_NOT_BUILDABLE', orderErrorMessage(order));
  }

  // The wallet signs and sends the transaction itself, so it must be the only signer. Jupiter's
  // automatic gasless (taker with < 0.01 SOL) adds its sponsor as fee payer and co-signer at
  // /execute; such an order can only complete in the app, which goes through /execute.
  const signers = orderSigners(order.transaction);
  const amount = formatUsdcAmount(rawAmount);
  if (signers.length !== 1 || signers[0] !== account) {
    const body: ActionPostResponse = {
      type: 'external-link',
      externalLink: inAppBuyUrl(url.origin, assetId, mint, amount),
      message: IN_APP_ONLY_MESSAGE,
    };
    return actionJsonResponse(body);
  }

  const body: ActionPostResponse = {
    type: 'transaction',
    transaction: order.transaction,
    message: `Buy ${tokenSymbol(detail, token)} with ${amount} USDC`,
  };
  return actionJsonResponse(body);
}
