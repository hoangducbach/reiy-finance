import { describe, expect, it } from 'vitest';
import { SOLANA_USDC_MINT } from './constants.js';
import { enforceIssuerPairConstraints, IssuerPairConstraintError } from './routing.js';
import type { SwapQuoteParams } from './types.js';

const ONDO_MINT = 'OndoNvdaMint1111111111111111111111111111111';
const SOL_MINT = 'So11111111111111111111111111111111111111112';

function params(overrides: Partial<SwapQuoteParams>): SwapQuoteParams {
  return {
    issuer: 'ondo',
    inputMint: SOLANA_USDC_MINT,
    outputMint: ONDO_MINT,
    rawAmount: '1000000',
    takerAddress: 'Taker11111111111111111111111111111111111111',
    slippageBps: 50,
    ...overrides,
  };
}

describe('enforceIssuerPairConstraints', () => {
  it('accepts an Ondo buy paid in USDC', () => {
    const input = params({});
    const result = enforceIssuerPairConstraints(input);
    expect(result).toEqual(input);
    expect(result).not.toBe(input);
  });

  it('accepts an Ondo sell into USDC', () => {
    const input = params({ inputMint: ONDO_MINT, outputMint: SOLANA_USDC_MINT });
    expect(enforceIssuerPairConstraints(input)).toEqual(input);
  });

  it('rejects an Ondo swap with no USDC side', () => {
    expect(() =>
      enforceIssuerPairConstraints(params({ inputMint: SOL_MINT, outputMint: ONDO_MINT })),
    ).toThrow(IssuerPairConstraintError);
    expect(() =>
      enforceIssuerPairConstraints(params({ inputMint: ONDO_MINT, outputMint: SOL_MINT })),
    ).toThrow(IssuerPairConstraintError);
  });

  it('rejects an Ondo swap where both sides are the same mint', () => {
    expect(() =>
      enforceIssuerPairConstraints(
        params({ inputMint: SOLANA_USDC_MINT, outputMint: SOLANA_USDC_MINT }),
      ),
    ).toThrow(IssuerPairConstraintError);
  });

  it.each(['xstocks', 'tessera', 'oro'] as const)(
    'passes %s swaps through unchanged as a new object',
    (issuer) => {
      const input = params({ issuer, inputMint: SOL_MINT, outputMint: ONDO_MINT });
      const result = enforceIssuerPairConstraints(input);
      expect(result).toEqual(input);
      expect(result).not.toBe(input);
    },
  );

  it('does not mutate the input', () => {
    const input = Object.freeze(params({}));
    expect(() => enforceIssuerPairConstraints(input)).not.toThrow();
  });
});
