import { isHalfSell, tradeSide, type TradeQuote, type TradeRequest } from './api';
import { checkSellAmount } from './sell-amount';
import { checkUsdcAmount } from './amount';
import type { TradeErrorView } from './errors';

/**
 * The trade flow as a pure state machine:
 *
 *   idle → [login] → [amount] → preparing → confirming → signing → executing → done
 *                                     │            │          │           └→ failed
 *                                     │            │          └→ confirming (wallet declined)
 *                                     │            └→ expired → preparing (new quote)
 *                                     └→ stale (COMMAND_STALE) | failed
 *
 * Side effects (requests, signing, toasts) live in `useTradeFlow`; this reducer only decides
 * which transitions are legal, so an out-of-order event (a late answer for a closed flow, a
 * double click) cannot move the flow somewhere unsafe.
 */

interface FlowBase {
  request: TradeRequest;
  /** USDC for buys, token units for asset sells; `null` for command sells (the BFF sells half). */
  amount: string | null;
}

interface WithQuote extends FlowBase {
  /** The wallet the order was built for; only that wallet may sign it. */
  taker: string;
  quote: TradeQuote;
}

export type TradeState =
  | { status: 'idle' }
  /** Waiting for sign-in. The flow continues at `next` once a wallet address is known. */
  | (FlowBase & { status: 'login'; next: 'amount' | 'preparing' })
  | (FlowBase & { status: 'amount' })
  | (FlowBase & { status: 'preparing'; taker: string })
  /** `notice`: why the last signature attempt did not go through. */
  | (WithQuote & { status: 'confirming'; notice: TradeErrorView | null })
  | (WithQuote & { status: 'expired' })
  | (WithQuote & { status: 'signing' })
  | (WithQuote & { status: 'executing' })
  | (WithQuote & { status: 'done'; signature: string })
  | (FlowBase & {
      status: 'failed';
      taker: string | null;
      quote: TradeQuote | null;
      error: TradeErrorView;
    })
  | (FlowBase & { status: 'stale'; error: TradeErrorView });

export type TradeStatus = TradeState['status'];

export type TradeEvent =
  /**
   * `amount`: a prefilled USDC amount. `review`: skip the amount step (the amount was already
   * chosen, e.g. in the asset sheet). `taker`: the signed-in wallet, or null to sign in first.
   */
  | {
      type: 'START';
      request: TradeRequest;
      amount: string | null;
      review: boolean;
      taker: string | null;
    }
  | { type: 'LOGGED_IN'; taker: string }
  | { type: 'LOGIN_CANCELLED' }
  | { type: 'SUBMIT_AMOUNT'; amount: string; taker: string }
  | { type: 'PREPARED'; quote: TradeQuote }
  | { type: 'PREPARE_FAILED'; error: TradeErrorView }
  | { type: 'EXPIRE' }
  | { type: 'REFRESH'; taker: string }
  | { type: 'SIGN' }
  | { type: 'SIGN_FAILED'; notice: TradeErrorView }
  | { type: 'SIGNED' }
  | { type: 'EXECUTED'; signature: string }
  | { type: 'EXECUTE_FAILED'; error: TradeErrorView }
  | { type: 'EDIT_AMOUNT' }
  | { type: 'CLOSE' };

export const IDLE: TradeState = { status: 'idle' };

/** States from which a buy or an asset sell can go back to the amount step. */
const EDITABLE: ReadonlySet<TradeStatus> = new Set(['confirming', 'expired', 'failed', 'stale']);

/** While the wallet signs or the trade is in flight, the flow cannot be closed or restarted. */
export function isBusy(state: TradeState): boolean {
  return state.status === 'signing' || state.status === 'executing';
}

export function tradeReducer(state: TradeState, event: TradeEvent): TradeState {
  switch (event.type) {
    case 'START': {
      if (isBusy(state)) return state;
      const halfSell = isHalfSell(event.request);
      const base = { request: event.request, amount: halfSell ? null : event.amount };
      // Skips the amount step only with an amount the BFF would accept.
      const review = halfSell || (event.review && isValidAmount(event.request, base.amount));
      const next = review ? 'preparing' : 'amount';
      if (event.taker === null) return { ...base, status: 'login', next };
      return next === 'amount'
        ? { ...base, status: 'amount' }
        : { ...base, status: 'preparing', taker: event.taker };
    }

    case 'LOGGED_IN':
      if (state.status !== 'login') return state;
      return state.next === 'amount'
        ? { request: state.request, amount: state.amount, status: 'amount' }
        : { request: state.request, amount: state.amount, status: 'preparing', taker: event.taker };

    case 'LOGIN_CANCELLED':
      return state.status === 'login' ? IDLE : state;

    case 'SUBMIT_AMOUNT': {
      if (state.status !== 'amount') return state;
      const check = amountCheck(state.request, event.amount);
      if (!check.ok) return state;
      return {
        request: state.request,
        amount: check.amount,
        status: 'preparing',
        taker: event.taker,
      };
    }

    case 'PREPARED':
      if (state.status !== 'preparing') return state;
      return { ...state, status: 'confirming', quote: event.quote, notice: null };

    case 'PREPARE_FAILED':
      if (state.status !== 'preparing') return state;
      return event.error.code === 'COMMAND_STALE'
        ? { request: state.request, amount: state.amount, status: 'stale', error: event.error }
        : { ...state, status: 'failed', quote: null, error: event.error };

    case 'EXPIRE':
      if (state.status !== 'confirming') return state;
      return {
        request: state.request,
        amount: state.amount,
        taker: state.taker,
        quote: state.quote,
        status: 'expired',
      };

    case 'REFRESH':
      if (state.status !== 'expired' && state.status !== 'failed') return state;
      return {
        request: state.request,
        amount: state.amount,
        status: 'preparing',
        taker: event.taker,
      };

    case 'SIGN':
      // Only a live quote with a transaction can be signed (AGENTS.md invariant 4).
      if (state.status !== 'confirming' || state.quote.transaction === '') return state;
      return {
        request: state.request,
        amount: state.amount,
        taker: state.taker,
        quote: state.quote,
        status: 'signing',
      };

    case 'SIGN_FAILED':
      if (state.status !== 'signing') return state;
      return { ...state, status: 'confirming', notice: event.notice };

    case 'SIGNED':
      if (state.status !== 'signing') return state;
      return { ...state, status: 'executing' };

    case 'EXECUTED':
      if (state.status !== 'executing') return state;
      return { ...state, status: 'done', signature: event.signature };

    case 'EXECUTE_FAILED':
      if (state.status !== 'executing') return state;
      return { ...state, status: 'failed', error: event.error };

    case 'EDIT_AMOUNT':
      if (!EDITABLE.has(state.status) || state.status === 'idle') return state;
      if (isHalfSell(state.request)) return state;
      return { request: state.request, amount: state.amount, status: 'amount' };

    case 'CLOSE':
      return isBusy(state) ? state : IDLE;
  }
}

/** USDC rules for buys, token-unit rules (up to the held balance) for asset sells. */
function amountCheck(request: TradeRequest, amount: string) {
  if (tradeSide(request) === 'buy') return checkUsdcAmount(amount);
  return checkSellAmount(amount, request.kind === 'asset' ? request.balance : null);
}

function isValidAmount(request: TradeRequest, amount: string | null): boolean {
  return amount !== null && amountCheck(request, amount).ok;
}
