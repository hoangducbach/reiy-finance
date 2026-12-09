import { z } from 'zod';
import type { ServerDeps } from '@/server/deps';
import { dataResponse, publicCacheControl } from '@/server/handlers/rwa/shared';

/** Edge cache lifetime for a quote; the adapter keeps its own (longer) Redis cache. */
export const REFERENCE_PRICE_CACHE_SECONDS = 15;

export type ReferencePricePathParams = { symbol: string };

// Only a cheap length bound here: the adapter normalizes the symbol (trim, uppercase) and throws
// InvalidSymbolError (400) or SymbolNotFoundError (404) itself.
const pathSchema = z.object({ symbol: z.string().min(1).max(20) });

/** `GET /api/reference-price/{symbol}` → `ReferencePriceQuote` for a US ticker such as `NVDA`. */
export async function handleReferencePrice(
  _request: Request,
  params: ReferencePricePathParams,
  deps: Pick<ServerDeps, 'referencePrice'>,
): Promise<Response> {
  const { symbol } = pathSchema.parse(params);
  const quote = await deps.referencePrice.getQuote(symbol);
  return dataResponse(quote, publicCacheControl(REFERENCE_PRICE_CACHE_SECONDS));
}
