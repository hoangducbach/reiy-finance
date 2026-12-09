import { COINGECKO_ATTRIBUTION, isSolanaAddress } from '@reiy/coingecko';
import { z } from 'zod';
import { jsonResponse } from '@/server/http';

/**
 * Cache-Control for market data a shared cache (CDN) may keep. `s-maxage` matches the TTL the
 * CoinGecko client uses in Redis, so the edge never holds data longer than the BFF would.
 * Browsers do not cache (no `max-age`); `stale-while-revalidate` lets the CDN serve the last
 * copy for one more TTL while it refreshes in the background.
 */
export function publicCacheControl(ttlSeconds: number): string {
  return `public, s-maxage=${ttlSeconds}, stale-while-revalidate=${ttlSeconds}`;
}

/** Cache-Control for per-user or safety-critical data that must never be stored. */
export const NO_STORE = 'no-store';

/** `200 { data }` with the given Cache-Control header. */
export function dataResponse<T>(data: T, cacheControl: string): Response {
  return jsonResponse({ data }, { headers: { 'cache-control': cacheControl } });
}

/** `200 { data, attribution }` for responses that carry CoinGecko `/onchain/*` data. */
export function onchainResponse<T>(data: T, cacheControl: string): Response {
  return jsonResponse(
    { data, attribution: COINGECKO_ATTRIBUTION },
    { headers: { 'cache-control': cacheControl } },
  );
}

/**
 * Parses the query string with `schema`. Repeated keys keep their last value; keys the schema
 * does not know are ignored. A ZodError becomes `400 BAD_REQUEST` in `withErrorHandling`.
 */
export function parseQuery<S extends z.ZodType>(request: Request, schema: S): z.output<S> {
  return schema.parse(Object.fromEntries(new URL(request.url).searchParams));
}

/** A query value that must be a decimal integer >= 1, such as `page`. */
export const positiveIntParam = z
  .string()
  .regex(/^\d+$/, 'must be a positive integer')
  .transform(Number)
  .pipe(z.int().min(1));

const SLUG = /^[a-z0-9][a-z0-9._-]{0,199}$/i;

/** A CoinGecko id such as `nvidia` or `spdr-s-p-500-etf`. */
export const slugParam = z.string().regex(SLUG, 'must be an id such as "nvidia"');

/** Comma-separated CoinGecko ids, such as `xstocks,ondo`. */
export const slugListParam = z
  .string()
  .max(2000)
  .refine(
    (value) => value.split(',').every((part) => SLUG.test(part)),
    'must be comma-separated ids',
  );

/** A base58 Solana address (mint or wallet). */
export const solanaAddressParam = z
  .string()
  .refine((value) => isSolanaAddress(value), 'must be a base58 Solana address');

export const mintPathSchema = z.object({ mint: solanaAddressParam });
export type MintPathParams = { mint: string };
