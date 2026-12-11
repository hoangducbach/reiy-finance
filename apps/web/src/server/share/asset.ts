import { getSolanaTokens } from '@reiy/coingecko';
import type { CoinGeckoClient } from '@reiy/coingecko';
import { displayTokenSymbol } from '@reiy/core';

const ASSET_ID = /^[a-z0-9][a-z0-9-]{0,99}$/;
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export interface SharedAsset {
  assetId: string;
  name: string;
  /** Display symbol of the shared token, or the stock ticker when the mint is not listed. */
  symbol: string;
  /** The mint, only when it is a Solana token of this asset. */
  mint: string | null;
}

/**
 * What a shared `/rwa/{assetId}?mint=` link shows: the asset name and the token symbol. A mint
 * that does not belong to the asset is dropped, as the Actions API refuses it too. Returns null
 * for a malformed or unknown asset id; upstream failures also read as null, so a share page
 * still renders with generic text.
 */
export async function loadSharedAsset(
  coingecko: Pick<CoinGeckoClient, 'rwaDetail'>,
  assetId: string,
  mint: string | null,
): Promise<SharedAsset | null> {
  if (!ASSET_ID.test(assetId)) return null;
  try {
    const detail = await coingecko.rwaDetail(assetId);
    const token =
      mint !== null && BASE58.test(mint)
        ? getSolanaTokens(detail).find((candidate) => candidate.solanaMint === mint)
        : undefined;
    const tokenSymbol = token?.symbol?.trim();
    return {
      assetId,
      name: detail.name,
      symbol: tokenSymbol
        ? displayTokenSymbol(tokenSymbol, token?.issuer_details?.id ?? null)
        : detail.symbol.toUpperCase(),
      mint: token ? mint : null,
    };
  } catch {
    return null;
  }
}

/** Where a shared link lands in the app: the Command Deck with the asset sheet open. */
export function appAssetHref(assetId: string, mint: string | null): string {
  const query = new URLSearchParams({ asset: assetId });
  if (mint) query.set('mint', mint);
  return `/app?${query.toString()}`;
}
