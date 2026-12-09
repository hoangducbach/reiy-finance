import type {
  JupiterExecuteParams,
  JupiterOrderParams,
  JupiterReferralConfig,
  JupiterRouter,
} from './types.js';

/** A request to Jupiter was rejected locally, before any network call. */
export class JupiterValidationError extends Error {
  override readonly name = 'JupiterValidationError';

  constructor(
    readonly field: string,
    message: string,
  ) {
    super(`${field}: ${message}`);
  }
}

const BASE58_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const POSITIVE_INTEGER = /^[1-9][0-9]*$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const U64_MAX = 18_446_744_073_709_551_615n;

export const REFERRAL_FEE_BPS_MIN = 50;
export const REFERRAL_FEE_BPS_MAX = 255;
export const SLIPPAGE_BPS_MAX = 10_000;

/** Router names `/order` accepts in `excludeRouters` (openapi-spec/swap/v2/swap.yaml). */
export const JUPITER_ROUTERS: readonly JupiterRouter[] = ['metis', 'jupiterz', 'dflow', 'okx'];

/** Shape check only (base58 alphabet, 32..44 chars); it does not decode the key. */
export function isBase58Address(value: unknown): value is string {
  return typeof value === 'string' && BASE58_ADDRESS.test(value);
}

/** Positive integer decimal string that fits in a u64 (no sign, decimals, exponent or leading 0). */
export function isRawAmount(value: unknown): value is string {
  return typeof value === 'string' && POSITIVE_INTEGER.test(value) && BigInt(value) <= U64_MAX;
}

function assertAddress(field: string, value: unknown): void {
  if (!isBase58Address(value)) {
    throw new JupiterValidationError(field, 'must be a base58 Solana address');
  }
}

function assertIntegerInRange(field: string, value: unknown, min: number, max: number): void {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new JupiterValidationError(field, `must be an integer from ${min} to ${max}`);
  }
}

export function validateReferral(referral: JupiterReferralConfig): void {
  assertAddress('referral.account', referral.account);
  assertIntegerInRange(
    'referral.feeBps',
    referral.feeBps,
    REFERRAL_FEE_BPS_MIN,
    REFERRAL_FEE_BPS_MAX,
  );
}

export function validateOrderParams(params: JupiterOrderParams): void {
  assertAddress('inputMint', params.inputMint);
  assertAddress('outputMint', params.outputMint);
  if (params.inputMint === params.outputMint) {
    throw new JupiterValidationError('outputMint', 'must differ from inputMint');
  }
  if (!isRawAmount(params.rawAmount)) {
    throw new JupiterValidationError(
      'rawAmount',
      'must be a positive integer decimal string in raw base units (u64)',
    );
  }
  assertAddress('taker', params.taker);
  if (params.slippageBps !== undefined) {
    assertIntegerInRange('slippageBps', params.slippageBps, 0, SLIPPAGE_BPS_MAX);
  }
  if (params.excludeRouters !== undefined) {
    assertRouters('excludeRouters', params.excludeRouters);
  }
}

function assertRouters(field: string, value: unknown): void {
  if (!Array.isArray(value)) {
    throw new JupiterValidationError(field, 'must be an array of router names');
  }
  for (const router of value) {
    if (!(JUPITER_ROUTERS as readonly unknown[]).includes(router)) {
      throw new JupiterValidationError(field, `must only contain ${JUPITER_ROUTERS.join(', ')}`);
    }
  }
  if (new Set(value).size !== value.length) {
    throw new JupiterValidationError(field, 'must not repeat a router');
  }
  if (value.length === JUPITER_ROUTERS.length) {
    throw new JupiterValidationError(field, 'must leave at least one router');
  }
}

export function validateExecuteParams(params: JupiterExecuteParams): void {
  const tx = params.signedTransaction;
  if (typeof tx !== 'string' || tx.length % 4 !== 0 || !BASE64.test(tx)) {
    throw new JupiterValidationError('signedTransaction', 'must be a base64 string');
  }
  if (typeof params.requestId !== 'string' || params.requestId.trim() === '') {
    throw new JupiterValidationError('requestId', 'must be a non-empty string');
  }
}
