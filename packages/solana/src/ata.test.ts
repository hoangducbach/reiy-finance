import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
} from '@solana/spl-token';
import { PublicKey } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import { findAssociatedTokenAddress } from './ata.js';

const OWNER = new PublicKey(new Uint8Array(32).fill(1));
const MINT = new PublicKey(new Uint8Array(32).fill(2));

function expectedAta(programId: PublicKey): string {
  return PublicKey.findProgramAddressSync(
    [OWNER.toBuffer(), programId.toBuffer(), MINT.toBuffer()],
    ASSOCIATED_TOKEN_PROGRAM_ID,
  )[0].toBase58();
}

describe('findAssociatedTokenAddress', () => {
  it('derives the legacy SPL Token ATA', () => {
    expect(findAssociatedTokenAddress(OWNER.toBase58(), MINT.toBase58(), false)).toBe(
      expectedAta(TOKEN_PROGRAM_ID),
    );
  });

  it('derives a different ATA for Token-2022 mints', () => {
    const ata = findAssociatedTokenAddress(OWNER.toBase58(), MINT.toBase58(), true);
    expect(ata).toBe(expectedAta(TOKEN_2022_PROGRAM_ID));
    expect(ata).not.toBe(expectedAta(TOKEN_PROGRAM_ID));
  });

  it('derives the well-known USDC ATA of a known wallet', () => {
    // Cross-check against an independent derivation path: the ATA program seeds.
    const usdc = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
    const owner = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
    const [expected] = PublicKey.findProgramAddressSync(
      [
        new PublicKey(owner).toBuffer(),
        TOKEN_PROGRAM_ID.toBuffer(),
        new PublicKey(usdc).toBuffer(),
      ],
      ASSOCIATED_TOKEN_PROGRAM_ID,
    );
    expect(findAssociatedTokenAddress(owner, usdc, false)).toBe(expected.toBase58());
  });
});
