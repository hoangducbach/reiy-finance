import { displayTokenSymbol, premiumPct } from '@reiy/core';
import type { AssetSolanaToken, TokenQuote } from './api';

/** One "way to own" an asset on Solana, ready to display. */
export interface TokenOption {
  mint: string;
  symbol: string;
  /** CoinGecko issuer id (`issuer_details.id`), the `issuer` of a swap quote. */
  issuerId: string | null;
  issuerName: string | null;
  priceUsd: number | null;
  reserveUsd: number | null;
  /** Percent points vs the NYSE close, `null` without a price or a close. */
  premiumPct: number | null;
  /** Lowest price among at least two priced tokens. */
  cheapest: boolean;
  /** Largest DEX reserve among at least two tokens with a reserve. */
  deepest: boolean;
}

/**
 * Joins the asset's Solana tokens with their live quotes and marks the cheapest and the deepest.
 * A badge only means something as a comparison, so a lone token gets none.
 */
export function buildTokenOptions(
  tokens: readonly AssetSolanaToken[],
  quotes: Readonly<Record<string, TokenQuote>>,
  referenceCloseUsd: number | null,
): TokenOption[] {
  const options = tokens.map((token) => {
    const quote = quotes[token.solanaMint];
    const priceUsd = quote?.priceUsd ?? null;
    const issuerId = token.issuer_details?.id?.trim() || null;
    const symbol = token.symbol?.trim();
    return {
      mint: token.solanaMint,
      symbol: symbol
        ? displayTokenSymbol(symbol, issuerId)
        : token.name?.trim() || token.solanaMint.slice(0, 4),
      issuerId,
      issuerName: token.issuer_details?.name?.trim() || null,
      priceUsd,
      reserveUsd: quote?.reserveUsd ?? null,
      premiumPct: premiumPct(priceUsd, referenceCloseUsd),
      cheapest: false,
      deepest: false,
    };
  });

  const cheapest = pickExtreme(options, (option) => option.priceUsd, 'min');
  const deepest = pickExtreme(options, (option) => option.reserveUsd, 'max');
  return options.map((option) => ({
    ...option,
    cheapest: option === cheapest,
    deepest: option === deepest,
  }));
}

function pickExtreme<T>(
  items: readonly T[],
  value: (item: T) => number | null,
  mode: 'min' | 'max',
): T | null {
  const candidates = items.filter((item) => {
    const v = value(item);
    return v !== null && Number.isFinite(v) && v > 0;
  });
  if (candidates.length < 2) return null;
  // First one wins a tie, so the badge does not jump between equal tokens.
  return candidates.reduce((best, item) => {
    const a = value(item) as number;
    const b = value(best) as number;
    return (mode === 'min' ? a < b : a > b) ? item : best;
  });
}
