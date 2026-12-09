import { COINGECKO_TTL, getSolanaTokens, marketChartTtl } from '@reiy/coingecko';
import { z } from 'zod';
import type { ServerDeps } from '@/server/deps';
import {
  dataResponse,
  parseQuery,
  positiveIntParam,
  publicCacheControl,
  slugListParam,
  slugParam,
} from './shared';

export type AssetPathParams = { id: string };

/** Longest numeric `days` window the chart accepts; `max` covers anything longer. */
export const CHART_MAX_DAYS = 365;

const assetPathSchema = z.object({ id: slugParam });

const tickersQuerySchema = z.object({
  order: z
    .enum(['last_traded_at_desc', 'last_traded_at_asc', 'volume_desc', 'volume_asc'])
    .optional(),
  issuer_ids: slugListParam.optional(),
  exchange_ids: slugListParam.optional(),
  page: positiveIntParam.optional(),
});

const chartQuerySchema = z.object({
  days: z.union([z.literal('max'), positiveIntParam.pipe(z.int().max(CHART_MAX_DAYS))]).default(1),
  interval: z.enum(['5m', 'hourly', 'daily']).optional(),
});

/** `GET /api/rwa/assets/{id}` → `/rwas/{id}`, plus `solanaTokens` (tokens with a Solana mint). */
export async function handleAssetDetail(
  _request: Request,
  params: AssetPathParams,
  deps: Pick<ServerDeps, 'coingecko'>,
): Promise<Response> {
  const { id } = assetPathSchema.parse(params);
  const detail = await deps.coingecko.rwaDetail(id);
  return dataResponse(
    { ...detail, solanaTokens: getSolanaTokens(detail) },
    publicCacheControl(COINGECKO_TTL.rwaDetail),
  );
}

/** `GET /api/rwa/assets/{id}/tickers` → `/rwas/{id}/tickers`. `depth` is always `true`. */
export async function handleAssetTickers(
  request: Request,
  params: AssetPathParams,
  deps: Pick<ServerDeps, 'coingecko'>,
): Promise<Response> {
  const { id } = assetPathSchema.parse(params);
  const query = parseQuery(request, tickersQuerySchema);
  const tickers = await deps.coingecko.rwaTickers(id, {
    ...(query.order !== undefined && { order: query.order }),
    ...(query.issuer_ids !== undefined && { issuer_ids: query.issuer_ids }),
    ...(query.exchange_ids !== undefined && { exchange_ids: query.exchange_ids }),
    ...(query.page !== undefined && { page: query.page }),
    depth: true,
  });
  return dataResponse(tickers, publicCacheControl(COINGECKO_TTL.rwaTickers));
}

/** `GET /api/rwa/assets/{id}/chart` → `/rwas/{id}/market_chart`. `days` 1..365 or `max`. */
export async function handleAssetChart(
  request: Request,
  params: AssetPathParams,
  deps: Pick<ServerDeps, 'coingecko'>,
): Promise<Response> {
  const { id } = assetPathSchema.parse(params);
  const query = parseQuery(request, chartQuerySchema);
  const chart = await deps.coingecko.rwaMarketChart(id, {
    days: query.days,
    ...(query.interval !== undefined && { interval: query.interval }),
  });
  return dataResponse(chart, publicCacheControl(marketChartTtl(query.days)));
}
