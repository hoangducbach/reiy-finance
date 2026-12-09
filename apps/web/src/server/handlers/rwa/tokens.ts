import { COINGECKO_TTL } from '@reiy/coingecko';
import { inspectRwaMintSafety } from '@reiy/solana';
import { z } from 'zod';
import type { ServerDeps } from '@/server/deps';
import {
  NO_STORE,
  dataResponse,
  mintPathSchema,
  onchainResponse,
  parseQuery,
  publicCacheControl,
  solanaAddressParam,
} from './shared';
import type { MintPathParams } from './shared';

/** Most mints one `/api/rwa/tokens/prices` request may ask for (after removing duplicates). */
export const MAX_PRICE_MINTS = 100;

const pricesQuerySchema = z.object({
  mints: z
    .string()
    .transform((value) => [
      ...new Set(
        value
          .split(',')
          .map((mint) => mint.trim())
          .filter((mint) => mint !== ''),
      ),
    ])
    .pipe(z.array(solanaAddressParam).min(1).max(MAX_PRICE_MINTS)),
});

/**
 * `GET /api/rwa/tokens/{mint}/safety` → live Token2022SafetyGuard report from Solana RPC.
 * Never cached: a pause or a multiplier window must show up on the very next request.
 */
export async function handleTokenSafety(
  _request: Request,
  params: MintPathParams,
  deps: Pick<ServerDeps, 'solana' | 'now'>,
): Promise<Response> {
  const { mint } = mintPathSchema.parse(params);
  const report = await inspectRwaMintSafety(deps.solana, mint, deps.now);
  return dataResponse(report, NO_STORE);
}

/** `GET /api/rwa/tokens/{mint}/info` → `/onchain/networks/solana/tokens/{mint}/info`. */
export async function handleTokenInfo(
  _request: Request,
  params: MintPathParams,
  deps: Pick<ServerDeps, 'coingecko'>,
): Promise<Response> {
  const { mint } = mintPathSchema.parse(params);
  const info = await deps.coingecko.onchainTokenInfo(mint);
  return onchainResponse(info.data, publicCacheControl(COINGECKO_TTL.tokenInfo));
}

/** `GET /api/rwa/tokens/{mint}/holders` → top 40 holders (the Solana maximum). */
export async function handleTokenHolders(
  _request: Request,
  params: MintPathParams,
  deps: Pick<ServerDeps, 'coingecko'>,
): Promise<Response> {
  const { mint } = mintPathSchema.parse(params);
  // The client always asks for SOLANA_TOP_HOLDERS_MAX holders.
  const holders = await deps.coingecko.onchainTopHolders(mint);
  return onchainResponse(holders.data, publicCacheControl(COINGECKO_TTL.topHolders));
}

/** `GET /api/rwa/tokens/prices?mints=a,b` → USD prices keyed by mint (1..100 unique mints). */
export async function handleTokenPrices(
  request: Request,
  deps: Pick<ServerDeps, 'coingecko'>,
): Promise<Response> {
  const { mints } = parseQuery(request, pricesQuerySchema);
  const prices = await deps.coingecko.onchainTokenPrices(mints);
  return onchainResponse(prices, publicCacheControl(COINGECKO_TTL.tokenPrice));
}
