import { COINGECKO_TTL } from '@reiy/coingecko';
import { pickImageUrl } from '@reiy/core';
import { z } from 'zod';
import type { ServerDeps } from '@/server/deps';
import { dataResponse, publicCacheControl, slugParam } from './shared';

export type IssuerPathParams = { id: string };

/** `GET /api/rwa/issuers/{id}` data: what the UI needs to show an issuer's badge. */
export interface IssuerLogoData {
  id: string;
  name: string;
  /** https logo URL (`image.small`, then `thumb`, then `large`), or `null`. */
  image: string | null;
}

const issuerPathSchema = z.object({ id: slugParam });

/** `GET /api/rwa/issuers` → `/rwas/issuers/list`. */
export async function handleIssuers(
  _request: Request,
  deps: Pick<ServerDeps, 'coingecko'>,
): Promise<Response> {
  const issuers = await deps.coingecko.rwaIssuersList();
  return dataResponse(issuers, publicCacheControl(COINGECKO_TTL.rwaIssuersList));
}

/**
 * `GET /api/rwa/issuers/{id}` → `/rwas/issuers/{id}`, trimmed to id, name and logo. The upstream
 * body lists every token of the issuer (hundreds for xStocks), which the browser never needs.
 */
export async function handleIssuer(
  _request: Request,
  params: IssuerPathParams,
  deps: Pick<ServerDeps, 'coingecko'>,
): Promise<Response> {
  const { id } = issuerPathSchema.parse(params);
  const issuer = await deps.coingecko.rwaIssuer(id);
  const data: IssuerLogoData = {
    id: issuer.id,
    name: issuer.name,
    image: pickImageUrl(issuer.image),
  };
  return dataResponse(data, publicCacheControl(COINGECKO_TTL.rwaIssuer));
}
