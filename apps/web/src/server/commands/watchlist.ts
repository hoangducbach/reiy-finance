import { getSolanaTokens } from '@reiy/coingecko';
import { displayTokenSymbol, pickImageUrl } from '@reiy/core';
import type { CoinGeckoClient, RwaAssetType, RwaDetail, RwaMarketItem } from '@reiy/coingecko';

/** Assets in the Command Feed universe (spec §8.2). */
export const WATCHLIST_SIZE = 20;
/** Asset types the feed watches: tokenized stocks and ETFs. */
export const WATCHLIST_ASSET_TYPES: readonly RwaAssetType[] = ['stock', 'etf'];
/**
 * Most assets checked with `/rwas/{id}` per refresh while looking for {@link WATCHLIST_SIZE} with
 * a Solana token. Bounds the upstream calls when many top assets have no Solana deployment.
 */
export const WATCHLIST_SCAN_LIMIT = 60;
/** `/rwas/{id}` calls in flight at once while scanning. */
const SCAN_BATCH_SIZE = 10;
/** Rows read per asset type from `/rwas/markets`; far more than the watchlist needs. */
const MARKETS_PER_PAGE = 100;

export interface WatchlistToken {
  mint: string;
  /** Display symbol (`displayTokenSymbol`), e.g. `NVDAx`. */
  symbol: string;
  /** CoinGecko issuer id, e.g. `xstocks-ecosystem`. */
  issuerId: string | null;
}

export interface WatchlistAsset {
  /** CoinGecko RWA id. */
  assetId: string;
  assetName: string;
  /** Uppercase CoinGecko symbol, used as the NYSE ticker for the reference close. */
  ticker: string;
  /** Asset logo, an https URL, or `null`. */
  assetImage: string | null;
  tokens: WatchlistToken[];
}

export type WatchlistCoinGecko = Pick<CoinGeckoClient, 'rwaMarkets' | 'rwaDetail'>;

/**
 * The Solana tokens of an RWA as watchlist entries, or `null` when it has none. The logo comes
 * from the detail's image set, else from `fallbackImage` (the `/rwas/markets` row's `image`).
 */
export function toWatchlistAsset(
  detail: Pick<RwaDetail, 'id' | 'name' | 'symbol' | 'tokens'> & { image?: RwaDetail['image'] },
  fallbackImage?: string | null,
): WatchlistAsset | null {
  const seen = new Set<string>();
  const tokens: WatchlistToken[] = [];
  for (const token of getSolanaTokens(detail)) {
    if (seen.has(token.solanaMint)) continue;
    seen.add(token.solanaMint);
    const issuerId = token.issuer_details?.id ?? null;
    const symbol = token.symbol?.trim();
    tokens.push({
      mint: token.solanaMint,
      // Normalized once here, so the feed, prepare and the watchlist route all show `NVDAx`.
      symbol: symbol
        ? displayTokenSymbol(symbol, issuerId)
        : token.name?.trim() || detail.symbol.toUpperCase(),
      issuerId,
    });
  }
  if (tokens.length === 0) return null;
  return {
    assetId: detail.id,
    assetName: detail.name,
    ticker: detail.symbol.trim().toUpperCase(),
    assetImage: pickImageUrl(detail.image) ?? pickImageUrl(fallbackImage),
    tokens,
  };
}

function marketCap(item: RwaMarketItem): number {
  const value = item.tokenized_market_data?.market_cap;
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/**
 * The top {@link WATCHLIST_SIZE} stocks and ETFs by tokenized market cap that have at least one
 * Solana token, largest first. Both CoinGecko calls are cached by the client (60 s).
 *
 * @throws UpstreamError when `/rwas/markets` fails. An asset whose `/rwas/{id}` fails is skipped
 *   (and logged), so one bad asset does not empty the feed.
 */
export async function loadWatchlist(
  coingecko: WatchlistCoinGecko,
  log: (message: string) => void = () => {},
): Promise<WatchlistAsset[]> {
  const pages = await Promise.all(
    WATCHLIST_ASSET_TYPES.map((assetType) =>
      coingecko.rwaMarkets({
        asset_type: assetType,
        order: 'market_cap_desc',
        per_page: MARKETS_PER_PAGE,
      }),
    ),
  );
  const byId = new Map(pages.flat().map((item) => [item.id, item]));
  const ranked = [...byId.values()]
    .sort((a, b) => marketCap(b) - marketCap(a) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, WATCHLIST_SCAN_LIMIT);

  const watchlist: WatchlistAsset[] = [];
  for (let i = 0; i < ranked.length && watchlist.length < WATCHLIST_SIZE; i += SCAN_BATCH_SIZE) {
    const batch = ranked.slice(i, i + SCAN_BATCH_SIZE);
    const details = await Promise.all(
      batch.map((item) =>
        coingecko.rwaDetail(item.id).catch(() => {
          log(`cannot load /rwas/${item.id}; it is left out of the watchlist`);
          return null;
        }),
      ),
    );
    for (const [index, detail] of details.entries()) {
      const asset = detail === null ? null : toWatchlistAsset(detail, batch[index]?.image);
      if (asset !== null && watchlist.length < WATCHLIST_SIZE) watchlist.push(asset);
    }
  }
  return watchlist;
}
