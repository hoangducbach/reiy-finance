import { COINGECKO_ATTRIBUTION } from '@reiy/coingecko';
import { bestDisplayToken, premiumPct } from '@reiy/core';
import type {
  AssetSnapshot,
  MarketSessionState,
  ReferenceClose,
  TokenSafetyReport,
  TokenSnapshot,
  TradeBlockReason,
} from '@reiy/core';
import type { CommandHub, CommandWatchlistView } from '@/server/commands/hub';
import { errorResponse, jsonResponse } from '@/server/http';

/**
 * Prices in the hub move with every live tick, so a shared cache may keep a copy only briefly;
 * browsers never cache it (the deck refetches on focus and on feed updates).
 */
export const WATCHLIST_CACHE_CONTROL = 'public, max-age=0, s-maxage=15';

/** Seconds a client should wait before it asks again while the hub is still loading. */
export const WATCHLIST_RETRY_AFTER_S = 5;

/** What the Token2022SafetyGuard said about a token, for display (spec §2.2). */
export interface WatchlistTokenSafety {
  tradable: boolean;
  blockedReason: TradeBlockReason | null;
  isPaused: boolean;
  inMultiplierTransitionWindow: boolean;
  isToken2022: boolean;
  /** Shown to users (invariant 2). */
  permanentDelegate: string | null;
  transferHookProgramId: string | null;
}

export interface WatchlistToken {
  mint: string;
  symbol: string;
  issuerId: string | null;
  priceUsd: number | null;
  reserveUsd: number | null;
  /** Percent vs the NYSE close (negative = discount); `null` without a price or close. */
  premiumPct: number | null;
  /** `null` while unknown, which never counts as tradable. */
  safety: WatchlistTokenSafety | null;
}

export interface WatchlistAssetData {
  assetId: string;
  assetName: string;
  ticker: string;
  assetImage: string | null;
  reference: ReferenceClose | null;
  /** The token the Command Feed would show for this asset (`bestDisplayToken`), or `null`. */
  displayMint: string | null;
  tokens: WatchlistToken[];
}

export interface WatchlistData {
  /** ISO time of the hub's last evaluation. */
  updatedAt: string;
  session: MarketSessionState;
  assets: WatchlistAssetData[];
}

export type WatchlistSource = () => Pick<CommandHub, 'readWatchlist'>;

function toSafety(report: TokenSafetyReport | null): WatchlistTokenSafety | null {
  if (report === null) return null;
  return {
    tradable: report.canTrade,
    blockedReason: report.blockReason ?? null,
    isPaused: report.isPaused,
    inMultiplierTransitionWindow: report.inMultiplierTransitionWindow,
    isToken2022: report.isToken2022,
    permanentDelegate: report.permanentDelegate,
    transferHookProgramId: report.transferHookProgramId,
  };
}

function toToken(token: TokenSnapshot, reference: ReferenceClose | null): WatchlistToken {
  return {
    mint: token.mint,
    symbol: token.symbol,
    issuerId: token.issuerId,
    priceUsd: token.priceUsd,
    reserveUsd: token.reserveUsd,
    premiumPct: premiumPct(token.priceUsd, reference?.closeUsd),
    safety: toSafety(token.safety),
  };
}

function toAsset(asset: AssetSnapshot): WatchlistAssetData {
  return {
    assetId: asset.assetId,
    assetName: asset.assetName,
    ticker: asset.ticker,
    assetImage: asset.assetImage,
    reference: asset.reference,
    displayMint: bestDisplayToken(asset)?.mint ?? null,
    tokens: asset.tokens.map((token) => toToken(token, asset.reference)),
  };
}

export function toWatchlistData(view: CommandWatchlistView): WatchlistData {
  return {
    updatedAt: new Date(view.updatedAtMs).toISOString(),
    session: view.session,
    assets: view.assets.map(toAsset),
  };
}

/**
 * `GET /api/rwa/watchlist` → the command hub's watchlist from memory: no upstream call while the
 * hub is warm. A cold hub is started; if its first evaluation is not done within the hub's ready
 * timeout the answer is `503 UPSTREAM_ERROR` with `Retry-After`, never a silently empty list.
 */
export async function handleWatchlist(
  _request: Request,
  getHub: WatchlistSource,
): Promise<Response> {
  const view = await getHub().readWatchlist();
  if (view === null) {
    return errorResponse(503, 'UPSTREAM_ERROR', 'The watchlist is still loading', {
      headers: {
        'cache-control': 'no-store',
        'retry-after': String(WATCHLIST_RETRY_AFTER_S),
      },
    });
  }
  return jsonResponse(
    { data: toWatchlistData(view), attribution: COINGECKO_ATTRIBUTION },
    { headers: { 'cache-control': WATCHLIST_CACHE_CONTROL } },
  );
}
