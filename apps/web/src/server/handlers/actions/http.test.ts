import { ConfigError } from '@reiy/config';
import { UpstreamError } from '@reiy/core';
import { createActionHeaders } from '@solana/actions';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/server/http';
import {
  ACTIONS_HEADERS,
  ACTION_VERSION,
  actionErrorResponse,
  actionJsonResponse,
  actionOptionsResponse,
  toActionErrorResponse,
  withActionErrorHandling,
} from './http';
import { expectActionHeaders } from './test-support';

describe('ACTIONS_HEADERS', () => {
  it('equals createActionHeaders for mainnet and the announced spec version', () => {
    expect(ACTION_VERSION).toBe('2.2.1');
    expect(ACTIONS_HEADERS).toEqual(
      createActionHeaders({ chainId: 'mainnet', actionVersion: ACTION_VERSION }),
    );
    expect(ACTIONS_HEADERS['X-Blockchain-Ids']).toBe('solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp');
    expect(ACTIONS_HEADERS['X-Action-Version']).toBe('2.2.1');
    expect(ACTIONS_HEADERS['Access-Control-Allow-Origin']).toBe('*');
  });
});

describe('actionJsonResponse', () => {
  it('sends JSON with the Actions headers and no-store', async () => {
    const response = actionJsonResponse({ a: 1 }, { status: 201 });
    expect(response.status).toBe(201);
    expectActionHeaders(response);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ a: 1 });
  });

  it('lets callers override cache-control', () => {
    const response = actionJsonResponse({}, { headers: { 'cache-control': 'public, max-age=60' } });
    expect(response.headers.get('cache-control')).toBe('public, max-age=60');
  });
});

describe('actionOptionsResponse', () => {
  it('answers 204 with the Actions headers and no body', async () => {
    const response = actionOptionsResponse();
    expect(response.status).toBe(204);
    expectActionHeaders(response);
    expect(await response.text()).toBe('');
  });
});

describe('actionErrorResponse', () => {
  it('uses the Actions error shape', async () => {
    const response = actionErrorResponse(400, 'bad');
    expect(response.status).toBe(400);
    expectActionHeaders(response);
    expect(await response.json()).toEqual({ message: 'bad' });
  });
});

describe('toActionErrorResponse', () => {
  it.each([
    [new ApiError(422, 'ORDER_NOT_BUILDABLE', 'no tx'), 422, 'no tx'],
    [new UpstreamError('coingecko', 500, 'boom'), 502, 'coingecko request failed'],
    [new UpstreamError('jupiter', 429, 'slow down'), 429, 'jupiter rate limit reached'],
    [new UpstreamError('coingecko', 404, 'gone'), 404, 'coingecko has no such resource'],
    [new ConfigError([{ variable: 'X', problem: 'missing' }]), 500, 'Server is not configured'],
    [new Error('secret detail'), 500, 'Internal server error'],
  ])('maps %o to %i with a generic Actions message', async (error, status, message) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await toActionErrorResponse(error);
    expect(response.status).toBe(status);
    expectActionHeaders(response);
    expect(await response.json()).toEqual({ message });
  });
});

describe('withActionErrorHandling', () => {
  it('passes successful responses through', async () => {
    const ok = new Response('ok');
    expect(await withActionErrorHandling(async () => ok)()).toBe(ok);
  });

  it('turns thrown errors into Actions errors', async () => {
    const handler = withActionErrorHandling(async () => {
      throw new ApiError(400, 'BAD_REQUEST', 'nope');
    });
    const response = await handler();
    expect(response.status).toBe(400);
    expectActionHeaders(response);
    expect(await response.json()).toEqual({ message: 'nope' });
  });
});
