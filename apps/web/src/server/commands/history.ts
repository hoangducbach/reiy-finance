import type { CoinGeckoClient, OnchainPool } from '@reiy/coingecko';
import { alignDailyPremiums, UpstreamError } from '@reiy/core';
import type { ReferenceClose } from '@reiy/core';
import type { DailyCloseHistory } from '@reiy/reference-price';
import { createLimiter } from '@/server/limit';
import { parseUsd } from './snapshot';

/**
 * Loads each token's daily premium history against the NYSE close (spec §8.6): daily token
 * closes from the GeckoTerminal OHLCV of the token's deepest pool, and daily NYSE closes from one
 * batched Marketstack request for every ticker. The pure alignment and statistics live in
 * `@reiy/core`; this only fetches. The hub calls it once per UTC day per token.
 */

/** Daily candles asked for: covers the 30-day Marketstack window with room for weekends. */
export const HISTORY_CANDLES = 35;
/** What `normalizeSymbol` accepts; the watchlist already sends tickers trimmed and uppercase. */
const US_SYMBOL = /^[A-Z.]{1,10}$/;
/** CoinGecko history calls in flight at once. */
const HISTORY_CONCURRENCY = 4;

export interface HistoryRequest {
  mint: string;
  /** NYSE ticker of the token's asset, e.g. `NVDA`. */
  ticker: string;
}

/** Premiums (percent) per mint, oldest first. Tokens whose history failed are left out. */
export type PremiumHistoryLoader = (
  requests: readonly HistoryRequest[],
) => Promise<Map<string, number[]>>;

export interface PremiumHistoryLoaderOptions {
  coingecko: Pick<CoinGeckoClient, 'onchainTokenPools' | 'onchainPoolOhlcv'>;
  dailyCloses: DailyCloseHistory;
  /** Milliseconds since the epoch. */
  now: () => number;
  log?: (message: string) => void;
}

function describeError(error: unknown): string {
  return error instanceof UpstreamError ? error.message : 'unexpected error';
}

/** The token's deepest pool by USD reserve, or `null` when it has none. */
export function deepestPool(pools: readonly OnchainPool[]): string | null {
  let best: { address: string; reserve: number } | null = null;
  for (const pool of pools) {
    const address = pool.attributes?.address;
    const reserve = parseUsd(pool.attributes?.reserve_in_usd) ?? 0;
    if (typeof address !== 'string' || address === '') continue;
    if (best === null || reserve > best.reserve) best = { address, reserve };
  }
  return best?.address ?? null;
}

/** `[unixSeconds, o, h, l, close, v]` rows as one close per UTC date. */
export function candlesToCloses(rows: readonly (readonly number[])[]): ReferenceClose[] {
  const closes: ReferenceClose[] = [];
  for (const row of rows) {
    const [seconds, , , , close] = row;
    if (typeof seconds !== 'number' || !Number.isFinite(seconds)) continue;
    if (typeof close !== 'number' || !Number.isFinite(close) || close <= 0) continue;
    // A daily candle's timestamp is the start of its UTC day.
    closes.push({ date: new Date(seconds * 1000).toISOString().slice(0, 10), closeUsd: close });
  }
  return closes;
}

export function createPremiumHistoryLoader(
  options: PremiumHistoryLoaderOptions,
): PremiumHistoryLoader {
  const { coingecko, dailyCloses, now } = options;
  const log = options.log ?? ((message: string) => console.warn(`[bff] history: ${message}`));
  const limit = createLimiter(HISTORY_CONCURRENCY);

  async function tokenCloses(mint: string): Promise<ReferenceClose[]> {
    const pools = await coingecko.onchainTokenPools(mint);
    const pool = deepestPool(pools.data ?? []);
    if (pool === null) return [];
    const ohlcv = await coingecko.onchainPoolOhlcv(pool, {
      timeframe: 'day',
      token: mint,
      currency: 'usd',
      limit: HISTORY_CANDLES,
    });
    return candlesToCloses(ohlcv.data?.attributes?.ohlcv_list ?? []);
  }

  return async (requests) => {
    const result = new Map<string, number[]>();
    // Tickers that are no US symbol (funds without a listing) have no NYSE history.
    const valid = requests.filter((request) => US_SYMBOL.test(request.ticker));
    for (const request of requests) if (!valid.includes(request)) result.set(request.mint, []);
    if (valid.length === 0) return result;
    let nyse: Map<string, ReferenceClose[]>;
    try {
      nyse = await dailyCloses.getDailyCloses([...new Set(valid.map((r) => r.ticker))]);
    } catch (error) {
      log(`NYSE close history unavailable: ${describeError(error)}`);
      return result;
    }
    // Today's candle is still open: only completed UTC days count.
    const today = new Date(now()).toISOString().slice(0, 10);
    await Promise.all(
      valid.map((request) =>
        limit(async () => {
          const closes = nyse.get(request.ticker) ?? [];
          if (closes.length === 0) {
            result.set(request.mint, []);
            return;
          }
          try {
            result.set(
              request.mint,
              alignDailyPremiums(await tokenCloses(request.mint), closes, today),
            );
          } catch (error) {
            log(`token history failed for ${request.mint}: ${describeError(error)}`);
          }
        }),
      ),
    );
    return result;
  };
}
