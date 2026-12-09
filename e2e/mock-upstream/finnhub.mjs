/**
 * Finnhub API v1 mock, mounted under /finnhub/api/v1. Only /quote is used by the BFF
 * (packages/reference-price/src/finnhub.ts).
 */
import { FIXED_NOW_SEC, catalog } from './fixtures.mjs';
import { HttpError } from './http.mjs';

const { quotes, rateLimited, upstreamError } = catalog.referencePrice;

/**
 * @param {{ method: string, path: string, searchParams: URLSearchParams, headers: import('node:http').IncomingHttpHeaders }} request
 * @returns {{ status: number, body: unknown }}
 */
export function handleFinnhub({ method, path, searchParams, headers }) {
  const token = headers['x-finnhub-token'];
  if (typeof token !== 'string' || token === '') {
    throw new HttpError(401, { error: 'Please use an API key.' });
  }
  if (path !== '/quote') throw new HttpError(404, { error: `no route ${path}` });
  if (method !== 'GET') throw new HttpError(405, { error: 'method not allowed' });

  const symbol = searchParams.get('symbol') ?? '';
  if (symbol === rateLimited) {
    throw new HttpError(429, { error: 'API limit reached. Please try again later.' });
  }
  if (symbol === upstreamError) {
    throw new HttpError(500, { error: `internal error for token ${token}` });
  }
  const quote = quotes[symbol];
  if (!quote) {
    // Finnhub answers 200 with all-zero fields for symbols it does not know.
    return { status: 200, body: { c: 0, d: null, dp: null, h: 0, l: 0, o: 0, pc: 0, t: 0 } };
  }
  return { status: 200, body: { ...quote, t: FIXED_NOW_SEC } };
}
