/**
 * Types for the Jupiter Swap API V2 (`https://api.jup.ag/swap/v2`), `/order` and `/execute`.
 * Field names follow the official OpenAPI spec (openapi-spec/swap/v2/swap.yaml in jup-ag/docs).
 */

/** Routers that compete on `/order`. Kept open (`string`) so a new router does not break parsing. */
export type JupiterRouter = 'metis' | 'jupiterz' | 'dflow' | 'okx';

/** `ultra` when no optional params were sent, `manual` when e.g. slippageBps or referral was sent. */
export type JupiterOrderMode = 'ultra' | 'manual';

export interface JupiterReferralConfig {
  /** Referral account (Jupiter Ultra Referral Project) that receives the integrator fee. */
  account: string;
  /** Integrator fee in basis points, integer 50..255. Jupiter keeps 20% of it. */
  feeBps: number;
}

export interface JupiterClientOptions {
  /**
   * Sent as the `x-api-key` header when set. Never included in errors. Omit it for keyless
   * access, which Jupiter serves at a lower rate limit.
   */
  apiKey?: string;
  /** Defaults to {@link JUPITER_SWAP_V2_BASE_URL}. */
  baseUrl?: string;
  referral?: JupiterReferralConfig;
  /** Defaults to the global `fetch`. */
  fetch?: typeof fetch;
  /** Optional per-request timeout in milliseconds. No timeout when omitted. */
  timeoutMs?: number;
}

export interface JupiterOrderParams {
  inputMint: string;
  outputMint: string;
  /** Amount of the input token in raw base units, as a positive integer decimal string. */
  rawAmount: string;
  /** Wallet that signs the transaction. Required to receive a transaction. */
  taker: string;
  /** Integer 0..10000. When omitted Jupiter picks slippage automatically (RTSE). */
  slippageBps?: number;
  /**
   * Routers Jupiter must not use, sent as the comma-separated `excludeRouters` query param.
   * Excluding `jupiterz` keeps RFQ market makers out, whose quotes always need the market maker's
   * signature at `/execute`. Omit it (or pass an empty list) to let every router compete.
   */
  excludeRouters?: readonly JupiterRouter[];
}

/**
 * Why `/order` quoted a price but could not build a transaction. Derived from `router` + `errorCode`
 * (the same number means different things per router).
 */
export type JupiterOrderErrorReason =
  | 'INSUFFICIENT_FUNDS'
  | 'INSUFFICIENT_SOL_FOR_GAS'
  | 'BELOW_GASLESS_MINIMUM'
  | 'MISSING_TOKEN_ACCOUNT'
  | 'QUOTE_NOT_BUILDABLE'
  /** BFF-assigned: `/order` answered HTTP 400 because no router or market maker quoted. */
  | 'NO_QUOTE'
  | 'UNKNOWN';

export interface JupiterOrderError {
  /** Raw `errorCode` from Jupiter, or null when the response carried none. */
  code: number | null;
  reason: JupiterOrderErrorReason;
  /** Human-readable text from Jupiter. Display only, do not match on it. */
  message: string;
}

export interface JupiterPlatformFee {
  amount: string | null;
  feeBps: number | null;
  feeMint: string | null;
}

/** Normalized `/order` response. Optional upstream fields are `null` when absent. */
export interface JupiterOrder {
  /** Pass to `/execute` together with the signed transaction. */
  requestId: string;
  inputMint: string;
  outputMint: string;
  inAmount: string;
  outAmount: string;
  /** Minimum output after slippage. */
  otherAmountThreshold: string | null;
  slippageBps: number | null;
  /** Price impact in percentage points (-0.1 means -0.1%). */
  priceImpact: number | null;
  /** Winning router, normally a {@link JupiterRouter}. Kept as string for forward compatibility. */
  router: string | null;
  /** Normally a {@link JupiterOrderMode}. */
  mode: string | null;
  taker: string | null;
  /**
   * Base64 unsigned versioned transaction, or null when there is nothing to sign. Jupiter returns
   * `""` when it could quote but not build a transaction (see `error`); that is normalized to null.
   */
  transaction: string | null;
  /** Solana message version of `transaction` (0 or 1). */
  transactionVersion: number | null;
  /** Hard expiry for aggregator routes. */
  lastValidBlockHeight: string | null;
  /** Quote expiry for RFQ (JupiterZ) routes. */
  expireAt: string | null;
  /** Jupiter's own flag: signature and priority fees are paid by a wallet other than the taker. */
  gasless: boolean;
  signatureFeePayer: string | null;
  signatureFeeLamports: number | null;
  prioritizationFeePayer: string | null;
  prioritizationFeeLamports: number | null;
  rentFeePayer: string | null;
  rentFeeLamports: number | null;
  /** Total fee rate, including gasless cost recoup. */
  feeBps: number | null;
  feeMint: string | null;
  /** Jupiter platform fee only, excluding gasless cost recoup. */
  platformFee: JupiterPlatformFee | null;
  referralAccount: string | null;
  /** Set when no transaction could be built for the taker. */
  error: JupiterOrderError | null;
}

export interface JupiterExecuteParams {
  /** Base64 signed (or partially signed, for JupiterZ) transaction. */
  signedTransaction: string;
  requestId: string;
}

export interface JupiterExecuteSuccess {
  ok: true;
  status: 'Success';
  signature: string;
  slot: string | null;
  /** Input deducted from the wallet, including the fee when feeMint is the input mint. */
  totalInputAmount: string | null;
  /** Output reflected in the wallet, after the fee when feeMint is the output mint. */
  totalOutputAmount: string | null;
  inputAmountResult: string | null;
  outputAmountResult: string | null;
}

export interface JupiterExecuteFailure {
  ok: false;
  /** Upstream status, normally `Failed`. */
  status: string;
  /** Jupiter `code` (negative on failure), or null when absent. */
  code: number | null;
  /** Upstream `error` text, or a description of `code` when the text is missing. */
  message: string;
  /** Present on some failures; the transaction may still be looked up on chain. */
  signature: string | null;
}

export type JupiterExecuteResult = JupiterExecuteSuccess | JupiterExecuteFailure;

export interface JupiterClient {
  getOrder(params: JupiterOrderParams): Promise<JupiterOrder>;
  execute(params: JupiterExecuteParams): Promise<JupiterExecuteResult>;
}
