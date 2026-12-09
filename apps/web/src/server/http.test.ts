import { ConfigError } from '@reiy/config';
import { CoinGeckoInputError } from '@reiy/coingecko';
import { IssuerPairConstraintError, UpstreamError } from '@reiy/core';
import { JupiterValidationError } from '@reiy/jupiter';
import { InvalidSymbolError, SymbolNotFoundError } from '@reiy/reference-price';
import {
  InvalidMintAddressError,
  MintAccountNotFoundError,
  NotAMintAccountError,
} from '@reiy/solana';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ApiError, errorResponse, jsonResponse, toErrorResponse, withErrorHandling } from './http';

async function body(response: Response): Promise<{ error: { code: string; message: string } }> {
  return (await response.json()) as { error: { code: string; message: string } };
}

describe('jsonResponse', () => {
  it('serializes data with a JSON content type and keeps init', async () => {
    const response = jsonResponse({ a: 1 }, { status: 201, headers: { 'x-test': 'y' } });
    expect(response.status).toBe(201);
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(response.headers.get('x-test')).toBe('y');
    expect(await response.json()).toEqual({ a: 1 });
  });
});

describe('errorResponse', () => {
  it('omits details when not given', async () => {
    const response = errorResponse(400, 'BAD_REQUEST', 'bad');
    expect(await response.json()).toEqual({ error: { code: 'BAD_REQUEST', message: 'bad' } });
  });
});

describe('toErrorResponse', () => {
  it('maps ApiError as is, with details', async () => {
    const response = toErrorResponse(
      new ApiError(409, 'TRADE_BLOCKED', 'blocked', { blockReason: 'MINT_PAUSED_BY_ISSUER' }),
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: {
        code: 'TRADE_BLOCKED',
        message: 'blocked',
        details: { blockReason: 'MINT_PAUSED_BY_ISSUER' },
      },
    });
  });

  it('maps a ZodError to 400 with issue paths', async () => {
    const result = z.object({ amount: z.string() }).safeParse({ amount: 1 });
    if (result.success) throw new Error('expected a parse failure');
    const response = toErrorResponse(result.error);
    expect(response.status).toBe(400);
    const json = (await response.json()) as { error: { details: { path: string }[] } };
    expect(json.error.details[0]?.path).toBe('amount');
  });

  it.each([
    new CoinGeckoInputError('bad address'),
    new JupiterValidationError('rawAmount', 'must be a positive integer'),
    new InvalidMintAddressError('nope'),
    new NotAMintAccountError('wallet', 'owner is the System program'),
    new InvalidSymbolError('A B'),
    new IssuerPairConstraintError('ondo', 'needs USDC'),
  ])('maps %o to 400 BAD_REQUEST', async (error) => {
    const response = toErrorResponse(error);
    expect(response.status).toBe(400);
    expect((await body(response)).error.code).toBe('BAD_REQUEST');
  });

  it.each([new MintAccountNotFoundError('mint'), new SymbolNotFoundError('ZZZZ', 'finnhub_mvp')])(
    'maps %o to 404 NOT_FOUND',
    async (error) => {
      const response = toErrorResponse(error);
      expect(response.status).toBe(404);
      expect((await body(response)).error.code).toBe('NOT_FOUND');
    },
  );

  it('maps upstream 404, 429 and other failures without leaking upstream text', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const notFound = toErrorResponse(new UpstreamError('coingecko', 404, 'secret body'));
    expect(notFound.status).toBe(404);
    const limited = toErrorResponse(new UpstreamError('jupiter', 429, 'secret body'));
    expect(limited.status).toBe(429);
    expect((await body(limited)).error.code).toBe('RATE_LIMITED');
    const failed = toErrorResponse(new UpstreamError('finnhub', 500, 'secret body'));
    expect(failed.status).toBe(502);
    const failedBody = await body(failed);
    expect(failedBody.error.code).toBe('UPSTREAM_ERROR');
    expect(failedBody.error.message).not.toContain('secret');
  });

  it('keeps config and unknown errors generic', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const config = toErrorResponse(new ConfigError([{ variable: 'X', problem: 'missing' }]));
    expect(config.status).toBe(500);
    expect(await body(config)).toEqual({
      error: { code: 'CONFIG_ERROR', message: 'Server is not configured' },
    });
    const unknown = toErrorResponse(new Error('db password is hunter2'));
    expect(unknown.status).toBe(500);
    expect((await body(unknown)).error.message).toBe('Internal server error');
  });

  it('passes extra headers through', () => {
    const response = toErrorResponse(new ApiError(400, 'BAD_REQUEST', 'x'), { 'x-cors': '1' });
    expect(response.headers.get('x-cors')).toBe('1');
  });
});

describe('withErrorHandling', () => {
  it('returns the handler response, or an error response when it throws', async () => {
    const ok = withErrorHandling(async () => jsonResponse({ ok: true }));
    expect((await ok()).status).toBe(200);
    const failing = withErrorHandling(async () => {
      throw new ApiError(404, 'NOT_FOUND', 'missing');
    });
    expect((await failing()).status).toBe(404);
  });
});
