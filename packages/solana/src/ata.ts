import {
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token';
import { PublicKey } from '@solana/web3.js';

/**
 * Address of `owner`'s associated token account for `mint`. Jupiter spends from this account
 * only, so sell amounts must be capped by its balance, not by the sum of all token accounts.
 */
export function findAssociatedTokenAddress(
  owner: string,
  mint: string,
  isToken2022: boolean,
): string {
  return getAssociatedTokenAddressSync(
    new PublicKey(mint),
    new PublicKey(owner),
    false,
    isToken2022 ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID,
  ).toBase58();
}
