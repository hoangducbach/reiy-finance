import { PublicKey } from '@solana/web3.js';

const BASE58_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/**
 * True when `value` is the canonical base58 encoding of a 32-byte Solana public key.
 *
 * The regex rejects non-base58 characters cheaply; the round trip through `PublicKey` rejects
 * strings that decode to fewer or more than 32 bytes (web3.js pads short keys silently).
 */
export function isSolanaAddress(value: unknown): value is string {
  if (typeof value !== 'string' || !BASE58_ADDRESS.test(value)) return false;
  try {
    return new PublicKey(value).toBase58() === value;
  } catch {
    return false;
  }
}
