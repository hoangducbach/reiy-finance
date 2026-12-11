import type { Command } from '@reiy/core';
import { isBffError, type BffErrorCode } from '@/lib/api';
import { formatTokenAmount } from '@/lib/format';
import { USDC_DECIMALS, rawToDecimal } from './amount';
import type { TradeSide } from './api';

/**
 * Plain-language reading of every way a trade can fail (apps/web/API.md error table plus wallet
 * and execution failures). Components only render these views; they never parse error codes.
 */

export type TradeErrorCode =
  | BffErrorCode
  /** The user declined in the wallet. */
  | 'SIGN_REJECTED'
  /** The wallet failed to sign for another reason. */
  | 'SIGN_FAILED'
  /** The wallet that asked for the order is not connected any more. */
  | 'WALLET_NOT_CONNECTED'
  /** Jupiter answered `/execute` with a `Failed` status: the trade did not land. */
  | 'EXECUTE_FAILED';

/**
 * The one recovery the view offers:
 * - `retry`: ask for a new order (the old one is spent or never existed).
 * - `edit-amount`: back to the amount step (buys).
 * - `see-commands`: the command no longer holds; show the live feed.
 * - `none`: nothing to retry safely (blocked token, region, or a trade that may still land).
 */
export type TradeErrorAction = 'retry' | 'edit-amount' | 'see-commands' | 'none';

export interface TradeErrorView {
  code: TradeErrorCode;
  title: string;
  message: string;
  action: TradeErrorAction;
  /** A transaction that was sent and may have landed: link it, never invite a second trade. */
  signature?: string | null;
  /** `COMMAND_STALE`: the command rebuilt from fresh data, when there is one. */
  current?: Command | null;
}

export interface TradeErrorContext {
  side: TradeSide;
  /** Token symbol, e.g. `NVDAx`. */
  symbol: string;
  assetName: string;
  /** `prepare`: asking for the order. `execute`: sending the signed transaction. */
  stage: 'prepare' | 'execute';
}

const GENERIC: Pick<TradeErrorView, 'title' | 'message'> = {
  title: 'Something went wrong',
  message: 'Try again in a moment.',
};

export function describeTradeError(error: unknown, context: TradeErrorContext): TradeErrorView {
  if (!isBffError(error)) {
    return { code: 'UNKNOWN_ERROR', ...GENERIC, action: 'retry' };
  }
  const details = isRecord(error.details) ? error.details : {};
  const { side, symbol, assetName, stage } = context;

  switch (error.code) {
    case 'COMMAND_STALE':
      return {
        code: error.code,
        ...staleText(details.reason, context),
        action: 'see-commands',
        current: isCommand(details.current) ? details.current : null,
      };

    case 'TRADE_BLOCKED':
      return {
        code: error.code,
        title: 'Trading is blocked',
        message:
          details.blockReason === 'MINT_PAUSED_BY_ISSUER'
            ? `The issuer has paused ${symbol}. No one can trade it until the pause is lifted.`
            : details.blockReason === 'MULTIPLIER_TRANSITION_WINDOW'
              ? `${symbol} is changing its share multiplier. Trading reopens about 15 minutes after the change.`
              : `The safety check blocks ${symbol} right now.`,
        action: 'none',
      };

    case 'ORDER_NOT_BUILDABLE':
      return { code: error.code, ...notBuildable(details, context) };

    case 'GEO_BLOCKED':
      return {
        code: error.code,
        title: 'Not available in your region',
        message: 'Trading on Reiy is not available to US persons.',
        action: 'none',
      };

    case 'RATE_LIMITED':
      return {
        code: error.code,
        title: 'Too many requests',
        message: 'The market data or trading service is busy. Wait a few seconds, then try again.',
        action: 'retry',
      };

    case 'UPSTREAM_ERROR': {
      const signature = typeof details.signature === 'string' ? details.signature : null;
      if (signature) {
        return {
          code: error.code,
          title: 'Sent, but not confirmed',
          message:
            'Your trade was sent but its result is not known yet. Check it on Solscan before you trade again.',
          action: 'none',
          signature,
        };
      }
      return {
        code: error.code,
        title:
          stage === 'execute' ? 'The trade was not sent' : 'The trading service did not answer',
        message:
          stage === 'execute'
            ? 'Nothing was traded. Get a new quote and try again.'
            : 'A price or trading service did not answer. Try again.',
        action: 'retry',
      };
    }

    case 'NETWORK_ERROR':
      return stage === 'execute'
        ? {
            // The request may have reached the server: never suggest a blind retry.
            code: error.code,
            title: 'Connection lost while sending',
            message:
              'We could not hear back about your trade. Check your wallet activity before you trade again.',
            action: 'none',
          }
        : {
            code: error.code,
            title: 'No connection',
            message: 'Check your connection and try again.',
            action: 'retry',
          };

    case 'BAD_REQUEST':
      return {
        code: error.code,
        title: side === 'sell' ? 'This sale cannot be prepared' : 'This order cannot be prepared',
        message: sentence(error.message) ?? 'The order details were not accepted.',
        action: side === 'buy' && stage === 'prepare' ? 'edit-amount' : 'none',
      };

    case 'NOT_FOUND':
      return {
        code: error.code,
        title: 'Not found',
        message: `${symbol} or ${assetName} could not be found any more.`,
        action: 'none',
      };

    default:
      return { code: error.code, ...GENERIC, action: 'retry' };
  }
}

function staleText(reason: unknown, { side, symbol, assetName }: TradeErrorContext) {
  switch (reason) {
    case 'TOKEN_BLOCKED':
      return {
        title: 'Trading is blocked',
        message: `${symbol} is now blocked by its safety check, so this command was withdrawn.`,
      };
    case 'NO_REFERENCE':
      return {
        title: 'The NYSE close is missing',
        message: 'The NYSE close is not available right now, so the price cannot be compared.',
      };
    case 'MARKET_OPEN':
      return {
        title: 'The US market opened',
        message:
          'The NYSE close is no longer the latest price, so this command was withdrawn. Buy commands return when the market closes.',
      };
    case 'TOKEN_MISSING':
      return {
        title: 'The token is gone',
        message: `${symbol} is no longer listed for ${assetName}.`,
      };
    default:
      return {
        title: 'The price moved',
        message:
          side === 'sell'
            ? `Your gain on ${assetName} is no longer large enough, so this command was withdrawn.`
            : `${symbol} is no longer far enough below the NYSE close, so this command was withdrawn.`,
      };
  }
}

/** Raw USDC from error details as `"12.34"`, or null when it is not a raw amount. */
function usdcFromRaw(raw: unknown): string | null {
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) return null;
  return formatTokenAmount(rawToDecimal(raw, USDC_DECIMALS), { maxDecimals: 2 });
}

function notBuildable(
  details: Record<string, unknown>,
  { side, symbol }: TradeErrorContext,
): Pick<TradeErrorView, 'title' | 'message' | 'action'> {
  const buy = side === 'buy';
  switch (details.reason) {
    case 'BELOW_GASLESS_MINIMUM':
      return buy
        ? {
            title: 'Too small for a gas-free trade',
            message: 'Gas-free trades need about $10 or more. Try $10 or more.',
            action: 'edit-amount',
          }
        : {
            title: 'Too small for a gas-free trade',
            message: 'Half of your position is worth less than the gas-free minimum (about $10).',
            action: 'none',
          };
    case 'INSUFFICIENT_FUNDS': {
      if (!buy) {
        return {
          title: `Not enough ${symbol}`,
          message:
            details.haveRaw === '0'
              ? `Your wallet holds no ${symbol} to sell.`
              : `Your wallet does not hold enough ${symbol} for this sale.`,
          action: 'none',
        };
      }
      // Sent by the BFF's own balance check, before Jupiter is asked (API.md).
      const need = usdcFromRaw(details.needRaw);
      const have = usdcFromRaw(details.haveRaw);
      if (need === null || have === null) {
        return {
          title: 'Not enough USDC',
          message: 'Add USDC to your wallet, or try a smaller amount.',
          action: 'edit-amount',
        };
      }
      return {
        title: 'Not enough USDC',
        message: `Add USDC to your wallet. You have ${have} USDC; this order needs ${need} USDC.`,
        // An empty wallet gains nothing from a smaller amount: add USDC, then ask again.
        action: details.haveRaw === '0' ? 'retry' : 'edit-amount',
      };
    }
    case 'INSUFFICIENT_SOL_FOR_GAS':
      // The BFF asks for 0.005 SOL; "about 0.01" leaves room for a second trade.
      return buy
        ? {
            title: 'Not enough SOL for fees',
            message: 'Add about 0.01 SOL for fees, or buy $10 or more to go gas-free.',
            action: 'edit-amount',
          }
        : {
            title: 'Not enough SOL for fees',
            message: 'Add about 0.01 SOL to your wallet for fees.',
            action: 'none',
          };
    case 'MISSING_TOKEN_ACCOUNT':
      return buy
        ? {
            title: 'No USDC in this wallet',
            message: 'Add USDC to your wallet, then try again.',
            action: 'retry',
          }
        : {
            title: `No ${symbol} in this wallet`,
            message: `This wallet has no ${symbol} account to sell from.`,
            action: 'none',
          };
    case 'NO_QUOTE':
      return {
        title: 'No one is quoting this right now',
        message: `No market maker or route offered a price for ${symbol}. Try again in a few minutes.`,
        action: 'retry',
      };
    default:
      return {
        title: 'This trade cannot be built',
        message: 'Jupiter found no way to fill this order right now. Try again later.',
        action: buy ? 'edit-amount' : 'retry',
      };
  }
}

/**
 * Wallet failures while signing. Wallets report a declined request in their own words, so a
 * decline is recognised by its message; anything else is a generic failure. Nothing was sent in
 * either case: signing never broadcasts.
 */
export function describeSignError(error: unknown): TradeErrorView {
  if (error instanceof Error && error.name === 'WalletNotConnectedError') {
    return {
      code: 'WALLET_NOT_CONNECTED',
      title: 'Wallet not connected',
      message: 'The wallet that asked for this order is not connected. Reconnect it and try again.',
      action: 'retry',
    };
  }
  const message = error instanceof Error ? error.message : String(error ?? '');
  if (/reject|denied|declin|cancel|closed|abort/i.test(message)) {
    return {
      code: 'SIGN_REJECTED',
      title: 'Signature cancelled',
      message: 'Nothing was sent. Confirm again when you are ready.',
      action: 'none',
    };
  }
  return {
    code: 'SIGN_FAILED',
    title: 'Your wallet could not sign',
    message: 'Nothing was sent. Try again, or reconnect your wallet.',
    action: 'none',
  };
}

/** Jupiter `/execute` answered `Failed`: the trade did not land, so a new quote is safe. */
export function describeExecuteFailure(result: {
  message: string;
  signature: string | null;
}): TradeErrorView {
  return {
    code: 'EXECUTE_FAILED',
    title: 'Trade failed',
    message: `${sentence(result.message) ?? 'The trade did not go through.'} Nothing was traded.`,
    action: 'retry',
    signature: result.signature,
  };
}

/** Server messages come without a final period; the UI shows full sentences. */
function sentence(text: string | undefined): string | null {
  const trimmed = text?.trim();
  if (!trimmed) return null;
  const capitalized = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  return /[.!?]$/.test(capitalized) ? capitalized : `${capitalized}.`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isCommand(value: unknown): value is Command {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.title === 'string' &&
    isRecord(value.token) &&
    isRecord(value.action)
  );
}
