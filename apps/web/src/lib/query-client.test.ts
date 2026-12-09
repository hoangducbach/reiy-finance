import { describe, expect, it } from 'vitest';
import { BffError } from './api';
import { createQueryClient, DEFAULT_STALE_TIME_MS, shouldRetryQuery } from './query-client';

describe('shouldRetryQuery', () => {
  it('retries a network error or a 5xx once', () => {
    expect(shouldRetryQuery(0, new BffError(0, 'NETWORK_ERROR', 'offline'))).toBe(true);
    expect(shouldRetryQuery(0, new BffError(502, 'UPSTREAM_ERROR', 'down'))).toBe(true);
    expect(shouldRetryQuery(1, new BffError(502, 'UPSTREAM_ERROR', 'down'))).toBe(false);
  });

  it('never retries a 4xx or a non-BFF error', () => {
    expect(shouldRetryQuery(0, new BffError(400, 'BAD_REQUEST', 'bad'))).toBe(false);
    expect(shouldRetryQuery(0, new BffError(409, 'TRADE_BLOCKED', 'paused'))).toBe(false);
    expect(shouldRetryQuery(0, new BffError(429, 'RATE_LIMITED', 'slow down'))).toBe(false);
    expect(shouldRetryQuery(0, new Error('parse failed'))).toBe(false);
  });
});

describe('createQueryClient', () => {
  it('sets the shared defaults', () => {
    const defaults = createQueryClient().getDefaultOptions();

    expect(defaults.queries?.staleTime).toBe(DEFAULT_STALE_TIME_MS);
    expect(defaults.queries?.refetchOnWindowFocus).toBe(false);
    expect(defaults.queries?.retry).toBe(shouldRetryQuery);
    expect(defaults.mutations?.retry).toBe(false);
  });
});
