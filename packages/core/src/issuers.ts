import type { Issuer, KnownIssuer } from './types.js';

/**
 * CoinGecko issuer ids (`/rwas/issuers/list`, `tokens[].issuer_details.id`) that have their own
 * routing rules or analytics in the app. Checked against the live API on 2026-12-09.
 */
export const COINGECKO_ISSUER_IDS: Readonly<Record<string, KnownIssuer>> = {
  'xstocks-ecosystem': 'xstocks',
  'ondo-tokenized-assets': 'ondo',
  'tessera-tokenized-pre-ipo-assets': 'tessera',
};

const KNOWN_ISSUERS: ReadonlySet<string> = new Set<KnownIssuer>([
  'xstocks',
  'ondo',
  'tessera',
  'oro',
]);

/** Lowercase slug, 1–64 characters, single hyphens between parts (CoinGecko id format). */
export const ISSUER_ID_PATTERN = /^(?=.{1,64}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Resolves a CoinGecko issuer id or one of the app's short issuer names to an {@link Issuer}.
 * Issuers without special handling (Backpack, Securitize, ...) resolve to `other`: every MVP
 * trade is quoted against USDC, so they need no routing rule of their own.
 *
 * @throws RangeError when the input is not a well-formed issuer id.
 */
export function resolveIssuer(input: string): Issuer {
  if (!ISSUER_ID_PATTERN.test(input)) {
    throw new RangeError(`Invalid issuer id ${JSON.stringify(input.slice(0, 70))}`);
  }
  if (KNOWN_ISSUERS.has(input)) return input as KnownIssuer;
  return COINGECKO_ISSUER_IDS[input] ?? 'other';
}
