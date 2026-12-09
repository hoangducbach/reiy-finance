import { QueryClient } from '@tanstack/react-query';
import { isBffError } from './api';

/** Default `staleTime`. Features override it to match each route's `Cache-Control`. */
export const DEFAULT_STALE_TIME_MS = 30_000;

/**
 * Retry once, and only when a second try can help: no answer at all, or a 5xx. A 4xx (bad input,
 * `TRADE_BLOCKED`, `GEO_BLOCKED`, `RATE_LIMITED`, ...) answers the same way the second time.
 */
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (failureCount >= 1 || !isBffError(error)) return false;
  return error.code === 'NETWORK_ERROR' || error.status >= 500;
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: DEFAULT_STALE_TIME_MS,
        retry: shouldRetryQuery,
        // Live data arrives over SSE; a focus refetch would only duplicate it.
        refetchOnWindowFocus: false,
      },
      // A replayed swap could trade twice: mutations never retry on their own.
      mutations: { retry: false },
    },
  });
}
