import type { ImageUrlSet, TokenSafetyReport } from '@reiy/core';
import { fetchJson, fetchJsonEnvelope, type FetchJsonInit } from '@/lib/api';

/**
 * BFF calls behind the asset sheet (apps/web/API.md, "Market data" and "Streaming"). Only the
 * fields the UI reads are typed; the BFF passes CoinGecko's `/rwas/{id}` body through.
 */

export interface AssetSolanaToken {
  name?: string;
  symbol?: string;
  issuer_details?: { id?: string; name?: string };
  /** Resolved Solana mint (base58). */
  solanaMint: string;
}

export interface AssetDetail {
  id: string;
  name: string;
  /** Stock ticker, e.g. `SPY`. */
  symbol: string;
  /** CoinGecko logo sizes, passed through unchecked: read them with `pickImageUrl`. */
  image?: ImageUrlSet;
  solanaTokens: AssetSolanaToken[];
}

/** `GET /api/rwa/issuers/{id}` data. `image` is an https URL checked by the BFF, or `null`. */
export interface IssuerLogo {
  id: string;
  name: string;
  image: string | null;
}

/** Live view of one token: price from the stream, reserve from the REST read. */
export interface TokenQuote {
  priceUsd: number | null;
  reserveUsd: number | null;
}

export interface TokenQuotes {
  quotes: Record<string, TokenQuote>;
  attribution: string | null;
}

/** Wire shape of `GET /api/rwa/tokens/prices`: CoinGecko returns decimal strings. */
interface TokenPricesData {
  token_prices?: Record<string, string | null>;
  total_reserve_in_usd?: Record<string, string | null>;
}

/** Events of `GET /api/stream/prices`. */
export interface PriceStreamEvents {
  snapshot: { attribution?: string; prices: { mint: string; priceUsd: number }[] };
  price: { mint: string; priceUsd: number };
}

/** Events of `GET /api/stream/safety`. */
export interface SafetyStreamEvents {
  safety: TokenSafetyReport;
}

/** Cache times match each route's `Cache-Control` (FRONTEND.md §6). */
export const ASSET_DETAIL_STALE_MS = 300_000;
export const TOKEN_PRICES_STALE_MS = 15_000;
export const ISSUER_STALE_MS = 300_000;

export const assetKeys = {
  all: ['asset'] as const,
  detail: (assetId: string) => ['asset', assetId] as const,
  /** Mints are sorted so the same set always shares one cache entry. */
  quotes: (mints: readonly string[]) => ['token', 'quotes', [...mints].sort().join(',')] as const,
  safety: (mint: string) => ['token', mint, 'safety'] as const,
  issuer: (issuerId: string) => ['issuer', issuerId] as const,
};

export function fetchAssetDetail(assetId: string, init?: FetchJsonInit): Promise<AssetDetail> {
  return fetchJson<AssetDetail>(`/api/rwa/assets/${encodeURIComponent(assetId)}`, init);
}

export function fetchIssuerLogo(issuerId: string, init?: FetchJsonInit): Promise<IssuerLogo> {
  return fetchJson<IssuerLogo>(`/api/rwa/issuers/${encodeURIComponent(issuerId)}`, init);
}

export async function fetchTokenQuotes(
  mints: readonly string[],
  init?: FetchJsonInit,
): Promise<TokenQuotes> {
  const { data, attribution } = await fetchJsonEnvelope<TokenPricesData>(
    `/api/rwa/tokens/prices?mints=${mints.map(encodeURIComponent).join(',')}`,
    init,
  );
  const quotes: Record<string, TokenQuote> = {};
  for (const mint of mints) {
    quotes[mint] = {
      priceUsd: toNumber(data.token_prices?.[mint]),
      reserveUsd: toNumber(data.total_reserve_in_usd?.[mint]),
    };
  }
  return { quotes, attribution: attribution ?? null };
}

export function fetchTokenSafety(mint: string, init?: FetchJsonInit): Promise<TokenSafetyReport> {
  return fetchJson<TokenSafetyReport>(`/api/rwa/tokens/${encodeURIComponent(mint)}/safety`, init);
}

export function priceStreamUrl(mints: readonly string[]): string | null {
  if (mints.length === 0) return null;
  return `/api/stream/prices?mints=${[...mints].sort().map(encodeURIComponent).join(',')}`;
}

export function safetyStreamUrl(mint: string | null): string | null {
  return mint ? `/api/stream/safety?mint=${encodeURIComponent(mint)}` : null;
}

/** Display only: prices and reserves are shown, never used for token amount math. */
function toNumber(value: string | null | undefined): number | null {
  if (value === null || value === undefined || value.trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
