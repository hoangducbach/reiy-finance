import { describe, expect, it } from 'vitest';
import { makeCommand } from '@/features/commands/testing';
import type { TradeQuote, TradeRequest } from './api';
import type { TradeErrorView } from './errors';
import { IDLE, isBusy, tradeReducer, type TradeEvent, type TradeState } from './machine';

const TAKER = 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh';
const buy: TradeRequest = { kind: 'command', command: makeCommand() };
const sell: TradeRequest = {
  kind: 'command',
  command: makeCommand({ type: 'take_profit', action: { kind: 'sell' } }),
};

const quote = { requestId: 'r1', transaction: 'AQID' } as TradeQuote;
const failure: TradeErrorView = {
  code: 'UPSTREAM_ERROR',
  title: 'x',
  message: 'y',
  action: 'retry',
};
const stale: TradeErrorView = { ...failure, code: 'COMMAND_STALE', action: 'see-commands' };

function run(events: TradeEvent[], from: TradeState = IDLE): TradeState {
  return events.reduce(tradeReducer, from);
}

const start = (
  request: TradeRequest,
  taker: string | null = TAKER,
  amount: string | null = '20',
  review = false,
): TradeEvent => ({ type: 'START', request, amount, review, taker });

describe('tradeReducer', () => {
  it('walks a buy from the amount step to done', () => {
    let state = run([start(buy)]);
    expect(state).toEqual({ status: 'amount', request: buy, amount: '20' });

    state = run([{ type: 'SUBMIT_AMOUNT', amount: ' 25 ', taker: TAKER }], state);
    expect(state).toEqual({ status: 'preparing', request: buy, amount: '25', taker: TAKER });

    state = run([{ type: 'PREPARED', quote }], state);
    expect(state).toMatchObject({ status: 'confirming', quote, notice: null, taker: TAKER });

    state = run([{ type: 'SIGN' }], state);
    expect(state.status).toBe('signing');
    expect(isBusy(state)).toBe(true);

    state = run([{ type: 'SIGNED' }, { type: 'EXECUTED', signature: 'sig' }], state);
    expect(state).toMatchObject({ status: 'done', signature: 'sig', amount: '25' });
  });

  it('keeps an invalid amount on the amount step', () => {
    const state = run([start(buy), { type: 'SUBMIT_AMOUNT', amount: '1.1234567', taker: TAKER }]);
    expect(state.status).toBe('amount');
  });

  it('goes straight to prepare for sells and reviewed buys', () => {
    expect(run([start(sell)])).toEqual({
      status: 'preparing',
      request: sell,
      amount: null,
      taker: TAKER,
    });
    expect(run([start(buy, TAKER, '15', true)])).toMatchObject({
      status: 'preparing',
      amount: '15',
    });
    // A reviewed buy with an amount the BFF would refuse still stops at the amount step.
    expect(run([start(buy, TAKER, '0', true)]).status).toBe('amount');
  });

  it('waits for sign-in, then continues where the flow was going', () => {
    const login = run([start(buy, null)]);
    expect(login).toEqual({ status: 'login', request: buy, amount: '20', next: 'amount' });
    expect(run([{ type: 'LOGGED_IN', taker: TAKER }], login).status).toBe('amount');

    const sellLogin = run([start(sell, null)]);
    expect(run([{ type: 'LOGGED_IN', taker: TAKER }], sellLogin)).toMatchObject({
      status: 'preparing',
      taker: TAKER,
    });
    expect(run([{ type: 'LOGIN_CANCELLED' }], login)).toBe(IDLE);
  });

  it('turns COMMAND_STALE into the stale state and other failures into failed', () => {
    const preparing = run([start(sell)]);
    expect(run([{ type: 'PREPARE_FAILED', error: stale }], preparing)).toEqual({
      status: 'stale',
      request: sell,
      amount: null,
      error: stale,
    });
    expect(run([{ type: 'PREPARE_FAILED', error: failure }], preparing)).toMatchObject({
      status: 'failed',
      quote: null,
      error: failure,
    });
  });

  it('expires a quote and gets a new one', () => {
    const confirming = run([start(sell), { type: 'PREPARED', quote }]);
    const expired = run([{ type: 'EXPIRE' }], confirming);
    expect(expired.status).toBe('expired');
    // An expired quote can never be signed.
    expect(run([{ type: 'SIGN' }], expired)).toBe(expired);
    expect(run([{ type: 'REFRESH', taker: TAKER }], expired).status).toBe('preparing');
    // Expiry only applies while confirming.
    const signing = run([{ type: 'SIGN' }], confirming);
    expect(run([{ type: 'EXPIRE' }], signing)).toBe(signing);
  });

  it('never signs an order without a transaction', () => {
    const confirming = run([
      start(sell),
      { type: 'PREPARED', quote: { ...quote, transaction: '' } },
    ]);
    expect(run([{ type: 'SIGN' }], confirming)).toBe(confirming);
  });

  it('returns to the confirmation when the wallet declines', () => {
    const signing = run([start(sell), { type: 'PREPARED', quote }, { type: 'SIGN' }]);
    const notice = { ...failure, code: 'SIGN_REJECTED' as const };
    expect(run([{ type: 'SIGN_FAILED', notice }], signing)).toMatchObject({
      status: 'confirming',
      notice,
    });
  });

  it('keeps the quote when execution fails', () => {
    const executing = run([
      start(sell),
      { type: 'PREPARED', quote },
      { type: 'SIGN' },
      { type: 'SIGNED' },
    ]);
    expect(run([{ type: 'EXECUTE_FAILED', error: failure }], executing)).toMatchObject({
      status: 'failed',
      quote,
      taker: TAKER,
    });
  });

  it('cannot be closed or restarted while signing or executing', () => {
    const signing = run([start(sell), { type: 'PREPARED', quote }, { type: 'SIGN' }]);
    expect(run([{ type: 'CLOSE' }], signing)).toBe(signing);
    expect(run([start(buy)], signing)).toBe(signing);
    const executing = run([{ type: 'SIGNED' }], signing);
    expect(run([{ type: 'CLOSE' }], executing)).toBe(executing);
    expect(run([{ type: 'CLOSE' }], run([start(buy)]))).toBe(IDLE);
  });

  it('ignores events that do not belong to the current state', () => {
    const amount = run([start(buy)]);
    for (const event of [
      { type: 'PREPARED', quote },
      { type: 'SIGNED' },
      { type: 'EXECUTED', signature: 's' },
      { type: 'LOGGED_IN', taker: TAKER },
      { type: 'REFRESH', taker: TAKER },
    ] satisfies TradeEvent[]) {
      expect(tradeReducer(amount, event)).toBe(amount);
    }
    expect(tradeReducer(IDLE, { type: 'PREPARED', quote })).toBe(IDLE);
  });

  it('lets buys, but not sells, go back to the amount step', () => {
    const buyFailed = run([
      start(buy, TAKER, '20', true),
      { type: 'PREPARE_FAILED', error: failure },
    ]);
    expect(run([{ type: 'EDIT_AMOUNT' }], buyFailed)).toEqual({
      status: 'amount',
      request: buy,
      amount: '20',
    });
    const sellFailed = run([start(sell), { type: 'PREPARE_FAILED', error: failure }]);
    expect(run([{ type: 'EDIT_AMOUNT' }], sellFailed)).toBe(sellFailed);
  });
});
