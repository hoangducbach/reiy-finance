import { chooseBestQuote, ISSUER_ID_PATTERN } from '@reiy/core';
import type { Command, TokenSafetyReport } from '@reiy/core';
import { BffError, fetchJson, type FetchJsonInit } from '@/lib/api';
import { base64ToBytes } from './base64';

/**
 * BFF calls of the trade flow (apps/web/API.md, "Swap" and "Commands"): `POST
 * /api/commands/prepare`, `POST /api/swap/quote` and `POST /api/swap/execute`. The types mirror
 * the server's response bodies; client code cannot import `@/server`.
 */

/** `POST /api/swap/quote` data. Amounts are raw base units as integer strings. */
export interface SwapQuoteData {
  requestId: string;
  /** Base64 unsigned transaction. */
  transaction: string;
  inAmount: string;
  outAmount: string;
  gasless: boolean;
  router: string | null;
  feeBps: number | null;
  expireAt: string | null;
  safety: TokenSafetyReport;
}

export interface PreparedToken {
  mint: string;
  symbol: string;
  issuerId: string | null;
}

export interface PreparedChoice extends PreparedToken {
  /** Displayed shares bought (buy) or sold (sell), rounded down, as a decimal string. */
  shares: string;
  /** Jupiter `outAmount`, raw. */
  outAmount: string;
}

export interface PreparedAlternative extends PreparedToken {
  shares: string | null;
  /** How many percent more shares the chosen token gives. */
  chosenAdvantagePct: number | null;
  skipReason: 'ORDER_NOT_BUILDABLE' | 'QUOTE_FAILED' | null;
}

/** `POST /api/commands/prepare` data. */
export interface CommandPrepareData extends SwapQuoteData {
  commandId: string;
  chosen: PreparedChoice;
  alternatives: PreparedAlternative[];
  explanation: string | null;
}

/** One order ready to confirm, from either route. */
export interface TradeQuote extends SwapQuoteData {
  chosen: PreparedChoice;
  alternatives: PreparedAlternative[];
  explanation: string | null;
}

export type ExecuteData =
  | {
      status: 'Success';
      signature: string;
      slot?: string | null;
      totalInputAmount?: string | null;
      totalOutputAmount?: string | null;
    }
  | { status: 'Failed'; code: number | null; message: string; signature: string | null };

/**
 * What the user picked: a feed command, or a token from the asset sheet or Holdings. An asset
 * request buys by default; `side: 'sell'` sells an amount of the token the user chooses.
 */
export type TradeRequest =
  | { kind: 'command'; command: Command }
  | {
      kind: 'asset';
      assetId: string;
      assetName: string;
      /** The stock's logo (https), or `null`. */
      assetImage: string | null;
      token: PreparedToken;
      side?: TradeSide;
      /** Sells: the held balance as a decimal string (display and validation only), if known. */
      balance?: string | null;
      /** Sells: what the whole held balance cost, in USD, for the estimated profit or loss. */
      costBasisUsd?: number | null;
    };

export type TradeSide = 'buy' | 'sell';

export function tradeSide(request: TradeRequest): TradeSide {
  if (request.kind === 'asset') return request.side ?? 'buy';
  return request.command.action.kind === 'sell' ? 'sell' : 'buy';
}

/** A take-profit command: the BFF sells half the position, so there is no amount to pick. */
export function isHalfSell(request: TradeRequest): boolean {
  return request.kind === 'command' && request.command.action.kind === 'sell';
}

export function tradeToken(request: TradeRequest): PreparedToken {
  return request.kind === 'command' ? request.command.token : request.token;
}

export function tradeAssetName(request: TradeRequest): string {
  return request.kind === 'command' ? request.command.assetName : request.assetName;
}

export function tradeAssetImage(request: TradeRequest): string | null {
  return request.kind === 'command' ? request.command.assetImage : request.assetImage;
}

/** The devnet demo asset (API.md, "Devnet demo asset"): shown in the feed, never tradable. */
export const DEMO_ASSET_ID = 'reiy-demo';

export function isTradableAsset(assetId: string): boolean {
  return assetId !== DEMO_ASSET_ID;
}

export const PREPARE_PATH = '/api/commands/prepare';
export const QUOTE_PATH = '/api/swap/quote';
export const EXECUTE_PATH = '/api/swap/execute';

/**
 * Asks the BFF for an order. Command requests go through `prepare` (re-check, comparison,
 * explanation); asset buys and sells through `swap/quote` for the picked token. `amount` is USDC
 * for buys, token units for asset sells, and ignored for command sells (the BFF sells half).
 */
export async function requestTradeQuote(
  request: TradeRequest,
  amount: string | null,
  taker: string,
  init: Pick<FetchJsonInit, 'signal' | 'fetch'> = {},
): Promise<TradeQuote> {
  if (request.kind === 'command') {
    const side = tradeSide(request);
    const data = await fetchJson<CommandPrepareData>(PREPARE_PATH, {
      ...init,
      method: 'POST',
      json:
        side === 'buy'
          ? { commandId: request.command.id, amount, taker }
          : { commandId: request.command.id, taker },
    });
    return checkQuote(data);
  }

  const { token } = request;
  const side = tradeSide(request);
  const data = checkQuote(
    await fetchJson<SwapQuoteData>(QUOTE_PATH, {
      ...init,
      method: 'POST',
      json: {
        issuer: issuerParam(token.issuerId),
        side,
        rwaMint: token.mint,
        amount,
        taker,
      },
    }),
  );
  // Same share maths as prepare: raw token amount (bought, or sold after the BFF's cap), token
  // decimals, active Scaled UI multiplier.
  const { shares } = chooseBestQuote([
    {
      mint: token.mint,
      outRawAmount: side === 'buy' ? data.outAmount : data.inAmount,
      decimals: data.safety.decimals,
      activeMultiplier: data.safety.activeMultiplier,
    },
  ]).chosen;
  return {
    ...data,
    chosen: { ...token, shares, outAmount: data.outAmount },
    alternatives: [],
    explanation: null,
  };
}

export function executeTrade(
  body: { signedTransaction: string; requestId: string; taker: string },
  init: Pick<FetchJsonInit, 'fetch'> = {},
): Promise<ExecuteData> {
  return fetchJson<ExecuteData>(EXECUTE_PATH, { ...init, method: 'POST', json: body });
}

/** The BFF accepts any well-formed CoinGecko issuer id; unknown ones route as `other`. */
function issuerParam(issuerId: string | null): string {
  return issuerId !== null && ISSUER_ID_PATTERN.test(issuerId) ? issuerId : 'other';
}

/**
 * Guards the one thing that must never slip through: an order without a transaction is not
 * signable (AGENTS.md invariant 4), even if the BFF ever answered 200 with one.
 */
function checkQuote<T extends SwapQuoteData>(data: T): T {
  if (typeof data?.requestId !== 'string' || data.requestId === '' || !data.safety) {
    throw new BffError(200, 'INVALID_RESPONSE', 'The order response is incomplete');
  }
  if (typeof data.transaction !== 'string' || data.transaction === '') {
    throw new BffError(422, 'ORDER_NOT_BUILDABLE', 'No transaction could be built for this quote');
  }
  try {
    base64ToBytes(data.transaction);
  } catch {
    throw new BffError(200, 'INVALID_RESPONSE', 'The order transaction is not base64');
  }
  return data;
}

/** Explorer link for a transaction signature. */
export function solscanTxUrl(signature: string): string {
  return `https://solscan.io/tx/${encodeURIComponent(signature)}`;
}
