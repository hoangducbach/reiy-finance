import type { TokenSafetyReport } from '../types.js';
import type { AssetSnapshot, TokenSnapshot } from './types.js';

/** Fixtures for the Command Feed tests. */

export const NVIDIA_IMAGE = 'https://coin-images.coingecko.com/coins/images/1/small/nvidia.png';

export const NVDAX = 'XsNVDAxMint11111111111111111111111111111111';
export const NVDAON = 'OnNVDAonMint1111111111111111111111111111111';

export function safeReport(mint: string): TokenSafetyReport {
  return {
    mint,
    isToken2022: true,
    decimals: 8,
    isPaused: false,
    inMultiplierTransitionWindow: false,
    activeMultiplier: 1,
    permanentDelegate: null,
    transferHookProgramId: null,
    canTrade: true,
  };
}

export function pausedReport(mint: string): TokenSafetyReport {
  return {
    ...safeReport(mint),
    isPaused: true,
    canTrade: false,
    blockReason: 'MINT_PAUSED_BY_ISSUER',
  };
}

export function windowReport(mint: string): TokenSafetyReport {
  return {
    ...safeReport(mint),
    inMultiplierTransitionWindow: true,
    canTrade: false,
    blockReason: 'MULTIPLIER_TRANSITION_WINDOW',
  };
}

export function token(overrides: Partial<TokenSnapshot> & { mint: string }): TokenSnapshot {
  return {
    symbol: 'NVDAx',
    issuerId: 'xstocks-ecosystem',
    priceUsd: 100,
    reserveUsd: 1_000_000,
    safety: safeReport(overrides.mint),
    ...overrides,
  };
}

/** NVIDIA with a $100 close on 2026-12-08 and the given tokens (NVDAx at $100 by default). */
export function asset(overrides: Partial<AssetSnapshot> = {}): AssetSnapshot {
  return {
    assetId: 'nvidia',
    assetName: 'NVIDIA',
    ticker: 'NVDA',
    assetImage: NVIDIA_IMAGE,
    reference: { closeUsd: 100, date: '2026-12-08' },
    tokens: [token({ mint: NVDAX })],
    ...overrides,
  };
}

/** An asset with one token at `priceUsd` against a $100 close. */
export function pricedAsset(
  assetId: string,
  priceUsd: number,
  tokenOverrides: Partial<TokenSnapshot> = {},
): AssetSnapshot {
  const mint = `${assetId}-mint`;
  return asset({
    assetId,
    assetName: assetId.toUpperCase(),
    ticker: assetId.toUpperCase(),
    tokens: [token({ mint, symbol: `${assetId.toUpperCase()}x`, priceUsd, ...tokenOverrides })],
  });
}
