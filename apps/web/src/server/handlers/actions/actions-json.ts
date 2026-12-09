import type { ActionsJson } from '@solana/actions';
import { actionJsonResponse } from './http';

/**
 * Rules of `/actions.json`: website URLs `/rwa/{assetId}?mint=...` unfurl into the Actions API,
 * and Actions API URLs map to themselves so clients can use them directly.
 */
export const ACTIONS_JSON: ActionsJson = {
  rules: [
    { pathPattern: '/rwa/*', apiPath: '/api/actions/rwa/*' },
    { pathPattern: '/api/actions/**', apiPath: '/api/actions/**' },
  ],
};

/** `GET /actions.json` with the Actions CORS headers (spec §5.1). */
export function getActionsJson(): Response {
  // Static rules: clients and CDNs may cache them for an hour.
  return actionJsonResponse(ACTIONS_JSON, { headers: { 'cache-control': 'public, max-age=3600' } });
}
