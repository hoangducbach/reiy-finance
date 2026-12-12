'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef } from 'react';
import { toast } from 'sonner';
import { walletKeys } from '@/features/wallet/api';
import { useWalletSession } from '@/features/wallet/wallet-session';
import { DEFAULT_BUY_USDC } from './amount';
import {
  executeTrade,
  requestTradeQuote,
  tradeAssetName,
  tradeSide,
  tradeToken,
  type TradeRequest,
} from './api';
import { base64ToBytes, bytesToBase64 } from './base64';
import {
  describeExecuteFailure,
  describeSignError,
  describeTradeError,
  type TradeErrorContext,
} from './errors';
import { IDLE, isBusy, tradeReducer, type TradeState } from './machine';
import { showTradeFailure, showTradeSuccess } from './toasts';

/**
 * A quote is treated as expired this long before Jupiter's `expireAt`, so a signature that takes
 * a few seconds in the wallet still reaches `/execute` in time.
 */
export const EXPIRY_MARGIN_MS = 2_000;

/** After sign-in, how long to wait for the wallet address before giving up. */
export const WALLET_ADDRESS_TIMEOUT_MS = 15_000;

export interface TradeFlowOptions {
  /** "See current commands" after a stale command. */
  onSeeCommands?: () => void;
}

export interface StartTradeOptions {
  /** Prefilled amount: USDC for buys (the command's suggestion, else $20), tokens for sells. */
  amount?: string;
  /** Skip the amount step: the amount was already chosen. */
  review?: boolean;
}

export interface TradeFlow {
  state: TradeState;
  /**
   * Starts a trade. Returns false, doing nothing, when wallets are not configured: the caller
   * shows the read-only preview instead.
   */
  start: (request: TradeRequest, options?: StartTradeOptions) => boolean;
  submitAmount: (amount: string) => void;
  editAmount: () => void;
  /** A new quote after expiry or a failure. */
  refresh: () => void;
  /** Signs the confirmed order with the wallet (sign only) and sends it to `/api/swap/execute`. */
  sign: () => void;
  close: () => void;
  seeCommands: () => void;
}

/**
 * Runs the trade flow of FRONTEND.md §9 on top of the pure `tradeReducer`: prepare or quote,
 * confirm, sign with the wallet, execute through the BFF, report the result. Requests are never
 * retried; a late answer for an abandoned flow is dropped.
 */
export function useTradeFlow({ onSeeCommands }: TradeFlowOptions = {}): TradeFlow {
  const session = useWalletSession();
  const queryClient = useQueryClient();
  const [state, dispatch] = useReducer(tradeReducer, IDLE);

  const stateRef = useLatest(state);
  const sessionRef = useLatest(session);
  const seeCommandsRef = useLatest(onSeeCommands);
  /** Bumped by every new request and by close; answers from older runs are ignored. */
  const runRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  // Ask for an order whenever the flow enters `preparing` (start, amount, sign-in, refresh).
  // Keyed on the state object, so React's development double effects do not ask twice.
  const preparedFor = useRef<TradeState | null>(null);
  useEffect(() => {
    if (state.status !== 'preparing' || preparedFor.current === state) return;
    preparedFor.current = state;
    const run = ++runRef.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const { request, amount, taker } = state;

    requestTradeQuote(request, amount, taker, { signal: controller.signal }).then(
      (quote) => {
        if (run !== runRef.current) return;
        // A quote that looks expired on arrival means this device's clock is off: drop the
        // countdown and let Jupiter's /execute decide, instead of refreshing forever.
        const expireAt = expiryMs(quote.expireAt);
        const usable = expireAt === null || expireAt - EXPIRY_MARGIN_MS > Date.now();
        dispatch({ type: 'PREPARED', quote: usable ? quote : { ...quote, expireAt: null } });
      },
      (error: unknown) => {
        if (run !== runRef.current || controller.signal.aborted) return;
        dispatch({
          type: 'PREPARE_FAILED',
          error: describeTradeError(error, errorContext(request, 'prepare')),
        });
      },
    );
  }, [state]);

  // Continue after sign-in once the wallet address is known.
  useEffect(() => {
    if (state.status !== 'login') return;
    if (session.status === 'signed-in' && session.address) {
      dispatch({ type: 'LOGGED_IN', taker: session.address });
    }
  }, [state.status, session.status, session.address]);

  // Expire the quote on time; the confirmation then offers a new one.
  const expireAtMs = state.status === 'confirming' ? expiryMs(state.quote.expireAt) : null;
  useEffect(() => {
    if (expireAtMs === null) return;
    const timer = setTimeout(
      () => dispatch({ type: 'EXPIRE' }),
      Math.max(0, expireAtMs - EXPIRY_MARGIN_MS - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [expireAtMs]);

  const start = useCallback(
    (request: TradeRequest, options: StartTradeOptions = {}) => {
      const current = sessionRef.current;
      if (current.status === 'unavailable') return false;
      const taker = current.status === 'signed-in' ? current.address : null;
      dispatch({
        type: 'START',
        request,
        amount: options.amount ?? defaultAmount(request),
        review: options.review ?? false,
        taker,
      });
      if (taker === null) {
        current.login().then(
          () => {
            // Signed in, but the wallet may still be starting: wait for its address, not forever.
            setTimeout(() => {
              if (stateRef.current.status !== 'login') return;
              dispatch({ type: 'LOGIN_CANCELLED' });
              toast.error('Your wallet is not ready yet', {
                description: 'Try again in a moment.',
              });
            }, WALLET_ADDRESS_TIMEOUT_MS);
          },
          () => dispatch({ type: 'LOGIN_CANCELLED' }),
        );
      }
      return true;
    },
    [sessionRef, stateRef],
  );

  const submitAmount = useCallback(
    (amount: string) => {
      const taker = sessionRef.current.address;
      if (!taker) {
        dispatch({ type: 'CLOSE' });
        toast.error('Sign in again to trade');
        return;
      }
      dispatch({ type: 'SUBMIT_AMOUNT', amount, taker });
    },
    [sessionRef],
  );

  const refresh = useCallback(() => {
    const taker = sessionRef.current.address;
    if (!taker) {
      dispatch({ type: 'CLOSE' });
      toast.error('Sign in again to trade');
      return;
    }
    dispatch({ type: 'REFRESH', taker });
  }, [sessionRef]);

  const sign = useCallback(() => {
    const current = stateRef.current;
    if (current.status !== 'confirming') return;
    const expireAt = expiryMs(current.quote.expireAt);
    if (expireAt !== null && expireAt - EXPIRY_MARGIN_MS <= Date.now()) {
      dispatch({ type: 'EXPIRE' });
      return;
    }

    const { request, quote, taker } = current;
    const run = ++runRef.current;
    dispatch({ type: 'SIGN' });

    void (async () => {
      let signed: Uint8Array;
      try {
        // Sign only: the wallet never sends. Jupiter lands it through /execute, where JupiterZ
        // market makers add their signature (FRONTEND.md §9).
        signed = await sessionRef.current.signTransaction(base64ToBytes(quote.transaction), taker);
      } catch (error) {
        if (run === runRef.current) {
          dispatch({ type: 'SIGN_FAILED', notice: describeSignError(error) });
        }
        return;
      }
      dispatch({ type: 'SIGNED' });

      const side = tradeSide(request);
      try {
        const result = await executeTrade({
          signedTransaction: bytesToBase64(signed),
          requestId: quote.requestId,
          taker,
        });
        if (result.status === 'Success') {
          void queryClient.invalidateQueries({ queryKey: walletKeys.all(taker) });
          showTradeSuccess({
            side,
            shares: quote.chosen.shares,
            symbol: quote.chosen.symbol,
            signature: result.signature,
          });
          dispatch({ type: 'EXECUTED', signature: result.signature });
        } else {
          const error = describeExecuteFailure(result);
          showTradeFailure(error);
          dispatch({ type: 'EXECUTE_FAILED', error });
        }
      } catch (error) {
        const view = describeTradeError(error, errorContext(request, 'execute'));
        // The trade may still land: refresh the wallet anyway, like the BFF does.
        if (view.signature) void queryClient.invalidateQueries({ queryKey: walletKeys.all(taker) });
        dispatch({ type: 'EXECUTE_FAILED', error: view });
      }
    })();
  }, [queryClient, sessionRef, stateRef]);

  const close = useCallback(() => {
    if (isBusy(stateRef.current)) return;
    runRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    dispatch({ type: 'CLOSE' });
  }, [stateRef]);

  const editAmount = useCallback(() => dispatch({ type: 'EDIT_AMOUNT' }), []);

  const seeCommands = useCallback(() => {
    close();
    seeCommandsRef.current?.();
  }, [close, seeCommandsRef]);

  return { state, start, submitAmount, editAmount, refresh, sign, close, seeCommands };
}

function defaultAmount(request: TradeRequest): string {
  if (request.kind === 'command') {
    return request.command.action.suggestedAmountUsd ?? DEFAULT_BUY_USDC;
  }
  // A sell starts empty: the user picks a share of the balance or types an amount.
  return tradeSide(request) === 'sell' ? '' : DEFAULT_BUY_USDC;
}

function errorContext(request: TradeRequest, stage: TradeErrorContext['stage']): TradeErrorContext {
  return {
    side: tradeSide(request),
    symbol: tradeToken(request).symbol,
    assetName: tradeAssetName(request),
    stage,
  };
}

/**
 * Jupiter's `expireAt` as epoch ms: Unix seconds as a string (`"1765294260"`), also read as
 * milliseconds (13 digits) or ISO 8601. `null` when absent or unreadable: no countdown then.
 */
export function expiryMs(expireAt: string | null): number | null {
  if (!expireAt) return null;
  let ms: number;
  if (/^\d{1,11}$/.test(expireAt)) ms = Number(expireAt) * 1000;
  else if (/^\d{12,}$/.test(expireAt)) ms = Number(expireAt);
  else ms = Date.parse(expireAt);
  return Number.isFinite(ms) ? ms : null;
}

/** A ref that always holds the latest value, for callbacks that must keep their identity. */
function useLatest<T>(value: T) {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}
