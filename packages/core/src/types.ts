/**
 * Shared domain types. Other packages depend on these shapes, so change them
 * only together with every consumer.
 */

/** Issuers with their own routing rules or analytics. */
export type KnownIssuer = 'xstocks' | 'ondo' | 'tessera' | 'oro';

/** `other` covers every remaining CoinGecko issuer (Backpack, Securitize, ...). */
export type Issuer = KnownIssuer | 'other';

export type LegalStructure = 'TOKENIZED_EQUITY' | 'LOAN_PARTICIPATION';

export type TradeBlockReason = 'MINT_PAUSED_BY_ISSUER' | 'MULTIPLIER_TRANSITION_WINDOW';

/** Result of the Token2022SafetyGuard for one mint (spec §2.2). */
export interface TokenSafetyReport {
  mint: string;
  isToken2022: boolean;
  decimals: number;
  isPaused: boolean;
  inMultiplierTransitionWindow: boolean;
  activeMultiplier: number;
  permanentDelegate: string | null;
  transferHookProgramId: string | null;
  canTrade: boolean;
  blockReason?: TradeBlockReason;
}

/** Swap request before it is sent to the router (spec §4.1). */
export interface SwapQuoteParams {
  issuer: Issuer;
  inputMint: string;
  outputMint: string;
  /** Amount in raw base units, as a decimal string. */
  rawAmount: string;
  takerAddress: string;
  slippageBps?: number;
}

export type MarketSessionState = 'REGULAR' | 'PRE_MARKET' | 'AFTER_HOURS' | 'CLOSED';

export type ReferencePriceProvider =
  'finnhub_mvp' | 'marketstack_eod' | 'pyth_pro' | 'massive_stocks';

/**
 * `last`: a live or delayed last trade. `eod_close`: the official close of the latest completed
 * session (end-of-day feeds such as the Marketstack free plan), not a live price.
 */
export type ReferencePriceKind = 'last' | 'eod_close';

/** US reference price for a stock symbol (spec §6.2). */
export interface ReferencePriceQuote {
  symbol: string;
  priceUsd: number;
  session: MarketSessionState;
  updatedAtIso: string;
  sourceProvider: ReferencePriceProvider;
  /** What `priceUsd` is. Absent means `last`. */
  priceKind?: ReferencePriceKind;
}

export interface ReferencePriceAdapter {
  getQuote(symbol: string): Promise<ReferencePriceQuote>;
}
