import { COINGECKO_TTL } from '@reiy/coingecko';
import { z } from 'zod';
import type { ServerDeps } from '@/server/deps';
import {
  dataResponse,
  parseQuery,
  positiveIntParam,
  publicCacheControl,
  slugParam,
} from './shared';

/** Largest page `/rwas/markets` allows; also the screener default. */
export const SCREENER_MAX_PER_PAGE = 250;

const screenerQuerySchema = z.object({
  asset_type: z.enum(['stock', 'commodity', 'etf']).optional(),
  issuer: slugParam.optional(),
  order: z
    .enum(['market_cap_asc', 'market_cap_desc', 'volume_asc', 'volume_desc', 'id_asc', 'id_desc'])
    .optional(),
  page: positiveIntParam.optional(),
  per_page: positiveIntParam
    .pipe(z.int().max(SCREENER_MAX_PER_PAGE))
    .default(SCREENER_MAX_PER_PAGE),
});

/** `GET /api/rwa/screener` → `/rwas/markets`. */
export async function handleScreener(
  request: Request,
  deps: Pick<ServerDeps, 'coingecko'>,
): Promise<Response> {
  const query = parseQuery(request, screenerQuerySchema);
  const markets = await deps.coingecko.rwaMarkets({
    per_page: query.per_page,
    ...(query.asset_type !== undefined && { asset_type: query.asset_type }),
    ...(query.issuer !== undefined && { issuer: query.issuer }),
    ...(query.order !== undefined && { order: query.order }),
    ...(query.page !== undefined && { page: query.page }),
  });
  return dataResponse(markets, publicCacheControl(COINGECKO_TTL.rwaMarkets));
}
