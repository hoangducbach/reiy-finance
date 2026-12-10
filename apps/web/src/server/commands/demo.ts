import type { AssetSnapshot, TokenSafetyReport } from '@reiy/core';
import { latestPublishedEodDate } from '@reiy/reference-price';

/**
 * The hackathon devnet demo asset (DEMO_ASSET_MINT). A Token-2022 mint on devnet that the team
 * controls, so the live pause moment of the demo does not depend on a mainnet issuer. It is
 * always labelled as a devnet demo and can never be bought.
 */
export const DEMO_ASSET_ID = 'reiy-demo';
export const DEMO_ASSET_NAME = 'Reiy Demo Stock (devnet)';
export const DEMO_TICKER = 'DEMO';
export const DEMO_TOKEN_SYMBOL = 'DEMOx';
export const DEMO_ISSUER_ID = 'reiy-demo';
/** Above MIN_RESERVE_USD, so the demo token is display-eligible while it is tradable. */
export const DEMO_RESERVE_USD = 1_000_000;
export const DEMO_NOT_BUYABLE_MESSAGE = 'This is a devnet demo token; it cannot be bought.';

export interface DemoAssetSettings {
  /** Devnet Token-2022 mint. */
  mint: string;
  /** Fixed token price; below `referenceUsd` by at least 0.8% to show a buy command. */
  priceUsd: number;
  /** Fixed "NYSE close". */
  referenceUsd: number;
}

export function isDemoAssetId(assetId: string): boolean {
  return assetId === DEMO_ASSET_ID;
}

/**
 * The demo asset as one Command Feed snapshot. Price, reserve and reference are fixed; only the
 * safety report is live (devnet `accountSubscribe`), so pausing the mint is the one thing that
 * changes its command. The reference date is the latest published NYSE close, like a real one.
 */
export function demoAssetSnapshot(
  settings: DemoAssetSettings,
  safety: TokenSafetyReport | null,
  nowMs: number,
): AssetSnapshot {
  return {
    assetId: DEMO_ASSET_ID,
    assetName: DEMO_ASSET_NAME,
    ticker: DEMO_TICKER,
    // A devnet token has no CoinGecko listing, so no logo: the UI shows the ticker fallback.
    assetImage: null,
    reference: {
      closeUsd: settings.referenceUsd,
      date: latestPublishedEodDate(new Date(nowMs)),
    },
    tokens: [
      {
        mint: settings.mint,
        symbol: DEMO_TOKEN_SYMBOL,
        issuerId: DEMO_ISSUER_ID,
        priceUsd: settings.priceUsd,
        reserveUsd: DEMO_RESERVE_USD,
        safety,
      },
    ],
  };
}
