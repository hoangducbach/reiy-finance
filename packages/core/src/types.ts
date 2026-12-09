/**
 * Shared domain types. Other packages depend on these shapes, so change them
 * only together with every consumer.
 */

export type Issuer = 'xstocks' | 'ondo' | 'tessera' | 'oro';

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

export type ReferencePriceProvider = 'finnhub_mvp' | 'pyth_pro' | 'massive_stocks';

/** US reference price for a stock symbol (spec §6.2). */
export interface ReferencePriceQuote {
  symbol: string;
  priceUsd: number;
  session: MarketSessionState;
  updatedAtIso: string;
  sourceProvider: ReferencePriceProvider;
}

export interface ReferencePriceAdapter {
  getQuote(symbol: string): Promise<ReferencePriceQuote>;
}
