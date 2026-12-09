/**
 * Geofencing decision for `src/middleware.ts` (spec §6.1). Runs on the Edge runtime, so this file
 * must stay free of Node-only imports: no `@solana/actions`, `@solana/web3.js` or `@reiy/solana`.
 */
import { GEO_BLOCKED_STATUS, isGeoBlockedRequest } from '@reiy/core';

/** Header Vercel sets to the client's ISO 3166-1 alpha-2 country. */
export const COUNTRY_HEADER = 'x-vercel-ip-country';

/**
 * Edge-safe copy of `createActionHeaders({ chainId: 'mainnet', actionVersion: '2.2.1' })`. A unit
 * test asserts it equals the `@solana/actions` output used by the Actions routes, so they never
 * drift.
 */
export const EDGE_ACTIONS_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids',
  'Access-Control-Expose-Headers': 'X-Action-Version, X-Blockchain-Ids',
  'Content-Type': 'application/json',
  'X-Blockchain-Ids': 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
  'X-Action-Version': '2.2.1',
});

export const GEO_BLOCKED_MESSAGE =
  'This service is not available in your region (United States). Trading is geo-restricted.';

const ACTIONS_PREFIX = '/api/actions';

/**
 * `prepare` builds the swap order of a picked command, so it is geofenced exactly like
 * `POST /api/swap/quote` (spec §6.1, §8.4). The command stream only carries market data.
 */
export const COMMAND_PREPARE_PATH = '/api/commands/prepare';
const GEOFENCED_AS_PATH: Readonly<Record<string, string>> = {
  [COMMAND_PREPARE_PATH]: '/api/swap/quote',
};

export interface GeofenceRequest {
  method: string;
  pathname: string;
  /** Value of {@link COUNTRY_HEADER}, or null when absent. */
  country: string | null;
}

export type GeofenceDecision =
  | { blocked: false }
  | { blocked: true; status: number; headers: Record<string, string>; body: unknown };

function isActionsPath(pathname: string): boolean {
  return pathname === ACTIONS_PREFIX || pathname.startsWith(`${ACTIONS_PREFIX}/`);
}

/**
 * Decides whether a request must be answered with `451`. Pure, so it is unit tested without the
 * Next.js runtime.
 *
 * - Blocked: country `US` on `/api/swap/*` or `/api/actions/*` (rules of `isGeoBlockedRequest`),
 *   and on `/api/commands/prepare`, which is treated as a swap quote.
 * - A missing country header is not blocked (local runs, non-Vercel hosts).
 * - `OPTIONS` preflights pass even from the US: blocking them would surface as an opaque CORS
 *   failure in blink clients, while letting them through means the real GET or POST gets a
 *   readable `451` with the Actions CORS headers. The preflight itself returns no data.
 * - `/api/actions/*` gets the Actions error shape `{ message }` with the Actions CORS headers;
 *   `/api/swap/*` and `/api/commands/prepare` get the BFF error body `{ error: { code: 'GEO_BLOCKED', message } }`.
 */
export function decideGeofence({ method, pathname, country }: GeofenceRequest): GeofenceDecision {
  if (method.toUpperCase() === 'OPTIONS') return { blocked: false };
  const geofencedPath = GEOFENCED_AS_PATH[pathname] ?? pathname;
  if (!isGeoBlockedRequest({ country, pathname: geofencedPath })) return { blocked: false };

  if (isActionsPath(pathname)) {
    return {
      blocked: true,
      status: GEO_BLOCKED_STATUS,
      headers: { ...EDGE_ACTIONS_HEADERS, 'cache-control': 'no-store' },
      body: { message: GEO_BLOCKED_MESSAGE },
    };
  }
  return {
    blocked: true,
    status: GEO_BLOCKED_STATUS,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    body: { error: { code: 'GEO_BLOCKED', message: GEO_BLOCKED_MESSAGE } },
  };
}
