import { SOLANA_USDC_MINT } from './constants.js';
import type { SwapQuoteParams } from './types.js';

/** A swap breaks an issuer's routing rule and cannot be fixed safely. */
export class IssuerPairConstraintError extends Error {
  override readonly name = 'IssuerPairConstraintError';

  constructor(
    readonly issuer: SwapQuoteParams['issuer'],
    message: string,
  ) {
    super(message);
  }
}

/**
 * OndoRoutingGuard (spec §4.1): Ondo stock tokens trade only against USDC
 * (`SOLANA_USDC_MINT`). Swaps for other issuers pass through unchanged.
 *
 * Always returns a new object and never mutates `params`.
 *
 * An Ondo swap where neither side is USDC is rejected instead of rewritten:
 * `rawAmount` is denominated in the input mint, so swapping a mint for USDC
 * without rescaling the amount would quote a trade of a different value.
 *
 * @throws IssuerPairConstraintError for an Ondo swap with no USDC side.
 */
export function enforceIssuerPairConstraints(params: SwapQuoteParams): SwapQuoteParams {
  if (params.issuer !== 'ondo') {
    return { ...params };
  }
  if (params.inputMint === params.outputMint) {
    throw new IssuerPairConstraintError('ondo', 'Input and output mint must differ');
  }
  if (params.inputMint !== SOLANA_USDC_MINT && params.outputMint !== SOLANA_USDC_MINT) {
    throw new IssuerPairConstraintError('ondo', 'Ondo tokens can only be swapped against USDC');
  }
  return { ...params };
}
