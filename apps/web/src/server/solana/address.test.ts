import { SOLANA_USDC_MINT } from '@reiy/core';
import { PublicKey } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import { isSolanaAddress } from './address';

describe('isSolanaAddress', () => {
  it.each([
    SOLANA_USDC_MINT,
    '11111111111111111111111111111111',
    new PublicKey(new Uint8Array(32).fill(255)).toBase58(),
  ])('accepts %s', (value) => {
    expect(isSolanaAddress(value)).toBe(true);
  });

  it.each([
    ['empty', ''],
    ['non-base58 characters', '0OIl' + SOLANA_USDC_MINT.slice(4)],
    ['too short', '1111'],
    ['decodes to fewer than 32 bytes', 'z'.repeat(32)],
    ['decodes to more than 32 bytes', 'z'.repeat(44)],
    ['surrounding spaces', ` ${SOLANA_USDC_MINT} `],
    ['not a string', 42],
  ])('rejects %s', (_label, value) => {
    expect(isSolanaAddress(value)).toBe(false);
  });
});
