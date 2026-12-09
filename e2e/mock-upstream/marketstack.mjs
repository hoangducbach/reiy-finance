/**
 * Marketstack API v2 mock, mounted under /marketstack/v2. Only /eod/latest is used by the BFF
 * (packages/reference-price/src/marketstack.ts), with every symbol of a batch in one request.
 */
import { catalog } from './fixtures.mjs';
import { HttpError } from './http.mjs';

const { closes, closeDate, rateLimited, upstreamError } = catalog.referencePrice;

/**
 * @param {{ method: string, path: string, searchParams: URLSearchParams }} request
 * @returns {{ status: number, body: unknown }}
 */
export function handleMarketstack({ method, path, searchParams }) {
  // Marketstack only accepts the key as the access_key query parameter.
  const key = searchParams.get('access_key');
  if (key === null || key === '') {
    throw new HttpError(401, {
      error: { code: 'missing_access_key', message: 'You have not supplied an API Access Key.' },
    });
  }
  if (path !== '/eod/latest') throw new HttpError(404, { error: { code: 'not_found' } });
  if (method !== 'GET') throw new HttpError(405, { error: { code: 'method_not_allowed' } });

  const symbols = (searchParams.get('symbols') ?? '').split(',').filter(Boolean);
  if (symbols.length === 0) {
    throw new HttpError(422, { error: { code: 'validation_error', message: 'symbols required' } });
  }
  // One bad symbol fails the whole batch, as a real rate limit or outage would.
  if (symbols.includes(rateLimited)) {
    throw new HttpError(429, {
      error: { code: 'rate_limit_reached', message: 'You have exceeded your rate limit.' },
    });
  }
  if (symbols.includes(upstreamError)) {
    // Echo the key, as a misbehaving upstream might: the BFF must never pass it on.
    throw new HttpError(500, {
      error: { code: 'internal_error', message: `internal error for key ${key}` },
    });
  }
  // Unknown symbols are simply missing from `data`.
  const data = symbols
    .filter((symbol) => closes[symbol] !== undefined)
    .map((symbol) => ({
      open: closes[symbol],
      high: closes[symbol],
      low: closes[symbol],
      close: closes[symbol],
      volume: 1_000_000,
      symbol,
      exchange: 'XNAS',
      date: `${closeDate}T00:00:00+0000`,
    }));
  return {
    status: 200,
    body: { pagination: { limit: 100, offset: 0, count: data.length, total: data.length }, data },
  };
}
