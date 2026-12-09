import { COINGECKO_TTL } from '@reiy/coingecko';
import type { ServerDeps } from '@/server/deps';
import { dataResponse, publicCacheControl } from './shared';

/** `GET /api/rwa/issuers` → `/rwas/issuers/list`. */
export async function handleIssuers(
  _request: Request,
  deps: Pick<ServerDeps, 'coingecko'>,
): Promise<Response> {
  const issuers = await deps.coingecko.rwaIssuersList();
  return dataResponse(issuers, publicCacheControl(COINGECKO_TTL.rwaIssuersList));
}
