import type {
  AssetSnapshot,
  ReferenceClose,
  ReferencePriceAdapter,
  ReferencePriceQuote,
  TokenSafetyReport,
} from '@reiy/core';
import type { WatchlistAsset } from './watchlist';

/** What one evaluation knows about each token, looked up by mint. */
export interface TokenReadings {
  priceUsd(mint: string): number | null;
  reserveUsd(mint: string): number | null;
  safety(mint: string): TokenSafetyReport | null;
  /** Daily premium history (spec §8.6); without it buy commands carry no confidence. */
  premiumHistoryPct?(mint: string): readonly number[] | null;
}

/** A watchlist asset as one Command Feed snapshot. */
export function toAssetSnapshot(
  asset: WatchlistAsset,
  reference: ReferenceClose | null,
  readings: TokenReadings,
): AssetSnapshot {
  return {
    assetId: asset.assetId,
    assetName: asset.assetName,
    ticker: asset.ticker,
    assetImage: asset.assetImage,
    reference,
    tokens: asset.tokens.map((token) => ({
      mint: token.mint,
      symbol: token.symbol,
      issuerId: token.issuerId,
      priceUsd: readings.priceUsd(token.mint),
      reserveUsd: readings.reserveUsd(token.mint),
      safety: readings.safety(token.mint),
      ...(readings.premiumHistoryPct && {
        premiumHistoryPct: readings.premiumHistoryPct(token.mint),
      }),
    })),
  };
}

/**
 * The NYSE previous close from a reference quote. Only end-of-day closes (`eod_close`, the
 * Marketstack feed) qualify: command titles name the value "the NYSE close of {date}", so a live
 * last price (Finnhub, commercial feeds) would make that label false (spec §8.1 "Honest labels").
 */
export function referenceFromQuote(quote: ReferencePriceQuote): ReferenceClose | null {
  if (quote.priceKind !== 'eod_close') return null;
  if (!Number.isFinite(quote.priceUsd) || quote.priceUsd <= 0) return null;
  const date = quote.updatedAtIso.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return { closeUsd: quote.priceUsd, date };
}

/**
 * The asset's NYSE previous close, or `null` when it is missing, not an end-of-day close or the
 * feed failed. Concurrent calls are batched by the Marketstack adapter into one request.
 */
export async function loadReference(
  adapter: ReferencePriceAdapter,
  ticker: string,
): Promise<ReferenceClose | null> {
  try {
    return referenceFromQuote(await adapter.getQuote(ticker));
  } catch {
    // Unknown tickers (funds without a US listing) and feed outages leave the asset without a
    // reference: it gets no buy or off-hours commands, which is the safe outcome.
    return null;
  }
}

/** A CoinGecko decimal string as a finite number, or `null`. */
export function parseUsd(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
