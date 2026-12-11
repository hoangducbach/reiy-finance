import { describe, expect, it } from 'vitest';
import { makeCommand } from '@/features/commands/testing';
import { BffError } from '@/lib/api';
import {
  describeExecuteFailure,
  describeSignError,
  describeTradeError,
  type TradeErrorContext,
} from './errors';

const buy: TradeErrorContext = {
  side: 'buy',
  symbol: 'SPYX',
  assetName: 'S&P 500 ETF',
  stage: 'prepare',
};
const sell: TradeErrorContext = { ...buy, side: 'sell' };
const execute: TradeErrorContext = { ...buy, stage: 'execute' };

function bff(status: number, code: BffError['code'], details?: unknown, message = 'server text') {
  return new BffError(status, code, message, details);
}

describe('describeTradeError', () => {
  it('explains what changed for a stale command and points to the live feed', () => {
    const current = makeCommand({ title: 'Buy S&P 500 ETF 0.9% below the NYSE close' });
    const view = describeTradeError(
      bff(409, 'COMMAND_STALE', { reason: 'TRIGGER_GONE', current }),
      buy,
    );
    expect(view).toMatchObject({
      code: 'COMMAND_STALE',
      title: 'The price moved',
      action: 'see-commands',
      current,
    });
    expect(view.message).toContain('SPYX is no longer far enough below the NYSE close');

    expect(
      describeTradeError(
        bff(409, 'COMMAND_STALE', { reason: 'TOKEN_BLOCKED', current: null }),
        buy,
      ),
    ).toMatchObject({ title: 'Trading is blocked', current: null });
    expect(
      describeTradeError(bff(409, 'COMMAND_STALE', { reason: 'NO_REFERENCE' }), buy).message,
    ).toContain('NYSE close is not available');
    expect(
      describeTradeError(bff(409, 'COMMAND_STALE', { reason: 'TOKEN_MISSING' }), buy).message,
    ).toBe('SPYX is no longer listed for S&P 500 ETF.');
    expect(
      describeTradeError(bff(409, 'COMMAND_STALE', { reason: 'TRIGGER_GONE' }), sell).message,
    ).toContain('Your gain on S&P 500 ETF');
    expect(
      describeTradeError(bff(409, 'COMMAND_STALE', { reason: 'MARKET_OPEN' }), buy),
    ).toMatchObject({
      title: 'The US market opened',
      message:
        'The NYSE close is no longer the latest price, so this command was withdrawn. Buy commands return when the market closes.',
    });
  });

  it('ignores a malformed current command', () => {
    expect(
      describeTradeError(bff(409, 'COMMAND_STALE', { current: { id: 1 } }), buy).current,
    ).toBeNull();
  });

  it('names the block reason of TRADE_BLOCKED', () => {
    expect(
      describeTradeError(bff(409, 'TRADE_BLOCKED', { blockReason: 'MINT_PAUSED_BY_ISSUER' }), buy),
    ).toMatchObject({
      title: 'Trading is blocked',
      message: 'The issuer has paused SPYX. No one can trade it until the pause is lifted.',
      action: 'none',
    });
    expect(
      describeTradeError(
        bff(409, 'TRADE_BLOCKED', { blockReason: 'MULTIPLIER_TRANSITION_WINDOW' }),
        buy,
      ).message,
    ).toContain('changing its share multiplier');
  });

  it('gives a reason-specific fix for ORDER_NOT_BUILDABLE', () => {
    expect(
      describeTradeError(bff(422, 'ORDER_NOT_BUILDABLE', { reason: 'BELOW_GASLESS_MINIMUM' }), buy),
    ).toMatchObject({ message: expect.stringContaining('Try $10 or more'), action: 'edit-amount' });
    expect(
      describeTradeError(bff(422, 'ORDER_NOT_BUILDABLE', { reason: 'INSUFFICIENT_FUNDS' }), buy),
    ).toMatchObject({
      title: 'Not enough USDC',
      message: expect.stringContaining('Add USDC to your wallet'),
    });
    expect(
      describeTradeError(bff(422, 'ORDER_NOT_BUILDABLE', { reason: 'INSUFFICIENT_FUNDS' }), sell),
    ).toMatchObject({ title: 'Not enough SPYX', action: 'none' });
    expect(
      describeTradeError(
        bff(422, 'ORDER_NOT_BUILDABLE', { reason: 'INSUFFICIENT_SOL_FOR_GAS' }),
        buy,
      ).message,
    ).toBe('Add about 0.01 SOL for fees, or buy $10 or more to go gas-free.');
    expect(
      describeTradeError(bff(422, 'ORDER_NOT_BUILDABLE', { reason: 'MISSING_TOKEN_ACCOUNT' }), buy)
        .message,
    ).toContain('Add USDC to your wallet');
    expect(
      describeTradeError(bff(422, 'ORDER_NOT_BUILDABLE', { reason: 'NO_QUOTE' }), buy).title,
    ).toBe('No one is quoting this right now');
    expect(describeTradeError(bff(422, 'ORDER_NOT_BUILDABLE'), buy).title).toBe(
      'This trade cannot be built',
    );
  });

  it('names both USDC amounts when the wallet holds too little for a buy', () => {
    const details = {
      reason: 'INSUFFICIENT_FUNDS',
      code: null,
      mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
      needRaw: '20000000',
      haveRaw: '0',
    };
    expect(describeTradeError(bff(422, 'ORDER_NOT_BUILDABLE', details), buy)).toMatchObject({
      title: 'Not enough USDC',
      message: 'Add USDC to your wallet. You have 0 USDC; this order needs 20 USDC.',
      action: 'retry',
    });
    expect(
      describeTradeError(bff(422, 'ORDER_NOT_BUILDABLE', { ...details, haveRaw: '12345678' }), buy),
    ).toMatchObject({
      message: 'Add USDC to your wallet. You have 12.34 USDC; this order needs 20 USDC.',
      action: 'edit-amount',
    });
    // Malformed amounts fall back to the plain sentence.
    expect(
      describeTradeError(
        bff(422, 'ORDER_NOT_BUILDABLE', { ...details, needRaw: '1e6', haveRaw: -1 }),
        buy,
      ).message,
    ).toBe('Add USDC to your wallet, or try a smaller amount.');
  });

  it('says a sale has nothing to sell when the balance is zero', () => {
    expect(
      describeTradeError(
        bff(422, 'ORDER_NOT_BUILDABLE', {
          reason: 'INSUFFICIENT_FUNDS',
          needRaw: null,
          haveRaw: '0',
        }),
        sell,
      ),
    ).toMatchObject({
      title: 'Not enough SPYX',
      message: 'Your wallet holds no SPYX to sell.',
      action: 'none',
    });
  });

  it('asks for SOL in plain words when the wallet cannot pay its own fees', () => {
    const details = {
      reason: 'INSUFFICIENT_SOL_FOR_GAS',
      needLamports: '5000000',
      haveLamports: '0',
    };
    expect(describeTradeError(bff(422, 'ORDER_NOT_BUILDABLE', details), buy)).toMatchObject({
      title: 'Not enough SOL for fees',
      message: 'Add about 0.01 SOL for fees, or buy $10 or more to go gas-free.',
      action: 'edit-amount',
    });
    expect(describeTradeError(bff(422, 'ORDER_NOT_BUILDABLE', details), sell)).toMatchObject({
      title: 'Not enough SOL for fees',
      message: 'Add about 0.01 SOL to your wallet for fees.',
      action: 'none',
    });
  });

  it('says plainly when the region is blocked', () => {
    expect(describeTradeError(bff(451, 'GEO_BLOCKED'), buy)).toMatchObject({
      title: 'Not available in your region',
      action: 'none',
    });
  });

  it('offers a retry for rate limits and upstream failures before anything was sent', () => {
    expect(describeTradeError(bff(429, 'RATE_LIMITED'), buy).action).toBe('retry');
    expect(describeTradeError(bff(502, 'UPSTREAM_ERROR'), buy)).toMatchObject({
      action: 'retry',
      message: 'A price or trading service did not answer. Try again.',
    });
    expect(describeTradeError(bff(502, 'UPSTREAM_ERROR'), execute).message).toContain(
      'Nothing was traded',
    );
  });

  it('never invites a second trade when the first one may have landed', () => {
    expect(
      describeTradeError(bff(502, 'UPSTREAM_ERROR', { signature: 'sig123', code: -1 }), execute),
    ).toMatchObject({ title: 'Sent, but not confirmed', action: 'none', signature: 'sig123' });
    expect(describeTradeError(bff(0, 'NETWORK_ERROR'), execute).action).toBe('none');
    expect(describeTradeError(bff(0, 'NETWORK_ERROR'), buy).action).toBe('retry');
  });

  it('shows the server sentence for a bad request', () => {
    expect(
      describeTradeError(
        bff(400, 'BAD_REQUEST', undefined, 'The position is too small to sell half of it'),
        sell,
      ),
    ).toMatchObject({
      title: 'This sale cannot be prepared',
      message: 'The position is too small to sell half of it.',
      action: 'none',
    });
  });

  it('keeps 5xx and unknown failures generic', () => {
    expect(describeTradeError(bff(500, 'INTERNAL_ERROR'), buy).title).toBe('Something went wrong');
    expect(describeTradeError(new Error('boom'), buy)).toMatchObject({
      code: 'UNKNOWN_ERROR',
      action: 'retry',
    });
  });
});

describe('describeSignError', () => {
  it('recognises a declined signature', () => {
    expect(describeSignError(new Error('User rejected the request.'))).toMatchObject({
      code: 'SIGN_REJECTED',
      message: 'Nothing was sent. Confirm again when you are ready.',
    });
  });

  it('recognises a missing wallet', () => {
    const error = new Error('gone');
    error.name = 'WalletNotConnectedError';
    expect(describeSignError(error).code).toBe('WALLET_NOT_CONNECTED');
  });

  it('falls back to a generic failure', () => {
    expect(describeSignError(new Error('Internal JSON-RPC error')).code).toBe('SIGN_FAILED');
    expect(describeSignError(undefined).code).toBe('SIGN_FAILED');
  });
});

describe('describeExecuteFailure', () => {
  it('shows the Jupiter message and keeps the signature', () => {
    expect(describeExecuteFailure({ message: 'slippage exceeded', signature: 's1' })).toEqual({
      code: 'EXECUTE_FAILED',
      title: 'Trade failed',
      message: 'Slippage exceeded. Nothing was traded.',
      action: 'retry',
      signature: 's1',
    });
  });
});
