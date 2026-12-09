import {
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  getPausableConfig,
  getPermanentDelegate,
  getScaledUiAmountConfig,
  getTransferHook,
  unpackMint,
} from '@solana/spl-token';
import type { Mint } from '@solana/spl-token';
import { PublicKey } from '@solana/web3.js';
import type { DecodedMintState } from './safety.js';
import { InvalidMintAddressError, NotAMintAccountError } from './errors.js';

/** Raw mint account as returned by `Connection.getAccountInfo`. */
export interface RawMintAccount {
  owner: PublicKey;
  data: Buffer;
}

/** Parses a base58 mint address, throwing InvalidMintAddressError when it is not a 32-byte key. */
export function parseMintAddress(mint: string): PublicKey {
  try {
    return new PublicKey(mint);
  } catch (err) {
    throw new InvalidMintAddressError(mint, { cause: err });
  }
}

/**
 * Decodes a mint account owned by the legacy SPL Token program or by Token-2022.
 * Legacy mints have no extensions, so they decode as unpaused with no scaled UI amount.
 */
export function decodeMintAccount(mint: string, account: RawMintAccount): DecodedMintState {
  const isToken2022 = account.owner.equals(TOKEN_2022_PROGRAM_ID);
  if (!isToken2022 && !account.owner.equals(TOKEN_PROGRAM_ID)) {
    throw new NotAMintAccountError(
      mint,
      `owner ${account.owner.toBase58()} is neither the SPL Token nor the Token-2022 program`,
    );
  }

  const decoded = unpackOrThrow(mint, account, isToken2022);

  if (!isToken2022) {
    return {
      mint,
      isToken2022: false,
      decimals: decoded.decimals,
      paused: false,
      scaledUiAmount: null,
      permanentDelegate: null,
      transferHookProgramId: null,
    };
  }

  try {
    const scaled = getScaledUiAmountConfig(decoded);
    return {
      mint,
      isToken2022: true,
      decimals: decoded.decimals,
      paused: getPausableConfig(decoded)?.paused ?? false,
      scaledUiAmount: scaled
        ? {
            multiplier: scaled.multiplier,
            newMultiplier: scaled.newMultiplier,
            newMultiplierEffectiveTimestamp: scaled.newMultiplierEffectiveTimestamp,
          }
        : null,
      permanentDelegate: setAddressOrNull(getPermanentDelegate(decoded)?.delegate),
      transferHookProgramId: setAddressOrNull(getTransferHook(decoded)?.programId),
    };
  } catch (err) {
    throw new Error(`Malformed Token-2022 extension data on mint ${mint}`, { cause: err });
  }
}

function unpackOrThrow(mint: string, account: RawMintAccount, isToken2022: boolean): Mint {
  const programId = isToken2022 ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
  let decoded: Mint;
  try {
    decoded = unpackMint(
      parseMintAddress(mint),
      { owner: account.owner, data: account.data, executable: false, lamports: 0 },
      programId,
    );
  } catch (err) {
    if (err instanceof InvalidMintAddressError) throw err;
    const reason = err instanceof Error ? err.name : String(err);
    throw new NotAMintAccountError(mint, `data is not a valid mint (${reason})`, { cause: err });
  }
  if (!decoded.isInitialized) {
    throw new NotAMintAccountError(mint, 'the mint is not initialized');
  }
  return decoded;
}

/**
 * Token-2022 stores "not set" as the all-zero address. Real xStocks and Ondo mints carry the
 * TransferHook extension with that value, so reporting it as a hook program would be wrong.
 */
function setAddressOrNull(key: PublicKey | undefined): string | null {
  if (key === undefined || key.equals(PublicKey.default)) return null;
  return key.toBase58();
}
