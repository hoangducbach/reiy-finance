/**
 * Marketstack API v2 mock, mounted under /marketstack/v2. The BFF uses /eod/latest
 * (packages/reference-price/src/marketstack.ts) and /eod with `date_from` for the daily close
 * history (marketstack-history.ts), each with every symbol of a batch in one request.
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
  if (path !== '/eod/latest' && path !== '/eod') {
    throw new HttpError(404, { error: { code: 'not_found' } });
  }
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
  if (path === '/eod') return history(symbols, searchParams);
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

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Daily bars from `date_from` to yesterday (UTC), weekdays only, newest first, each at the
 * symbol's fixture close. Relative to the real clock, like the BFF in the e2e run.
 */
function history(symbols, searchParams) {
  const from = Date.parse(`${searchParams.get('date_from') ?? ''}T00:00:00Z`);
  if (Number.isNaN(from)) {
    throw new HttpError(422, { error: { code: 'validation_error', message: 'date_from' } });
  }
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  const data = [];
  for (let t = today - DAY_MS; t >= from; t -= DAY_MS) {
    const weekday = new Date(t).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    const date = new Date(t).toISOString().slice(0, 10);
    for (const symbol of symbols) {
      const close = closes[symbol];
      if (close === undefined) continue;
      data.push({
        open: close,
        high: close,
        low: close,
        close,
        adj_close: close,
        symbol,
        exchange: 'XNAS',
        date: `${date}T00:00:00+0000`,
      });
    }
  }
  const limit = Number(searchParams.get('limit') ?? '100');
  const page = data.slice(0, limit);
  return {
    status: 200,
    body: { pagination: { limit, offset: 0, count: page.length, total: data.length }, data: page },
  };
}
