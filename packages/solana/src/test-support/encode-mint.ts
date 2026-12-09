/**
 * Test-only helpers that build real on-chain mint account bytes, using the
 * same layouts as @solana/spl-token. Not exported from the package entry point.
 */
import {
  ACCOUNT_SIZE,
  ACCOUNT_TYPE_SIZE,
  AccountType,
  ExtensionType,
  LENGTH_SIZE,
  MINT_SIZE,
  MintLayout,
  PausableConfigLayout,
  PermanentDelegateLayout,
  ScaledUiAmountConfigLayout,
  TYPE_SIZE,
  TransferHookLayout,
  getMintLen,
  getTypeLen,
} from '@solana/spl-token';
import { PublicKey } from '@solana/web3.js';

export type MintExtensionFixture =
  | {
      type: ExtensionType.ScaledUiAmountConfig;
      multiplier: number;
      newMultiplier: number;
      newMultiplierEffectiveTimestamp: bigint;
    }
  | { type: ExtensionType.PausableConfig; paused: boolean }
  | { type: ExtensionType.PermanentDelegate; delegate: PublicKey }
  | { type: ExtensionType.TransferHook; programId: PublicKey };

export interface MintFixture {
  decimals: number;
  isInitialized?: boolean;
  extensions?: MintExtensionFixture[];
}

/** A deterministic, valid public key derived from a single seed byte. */
export function fixedKey(seed: number): PublicKey {
  return new PublicKey(new Uint8Array(32).fill(seed));
}

const AUTHORITY = fixedKey(9);

/**
 * Encodes a mint account. Without extensions the result is the 82-byte base
 * mint (legacy layout, also valid for Token-2022). With extensions it is the
 * Token-2022 layout: base mint, zero padding up to 165 bytes, the Mint account
 * type byte, then one TLV entry per extension.
 */
export function encodeMintAccountData(fixture: MintFixture): Buffer {
  const extensions = fixture.extensions ?? [];
  const data = Buffer.alloc(getMintLen(extensions.map((e) => e.type)));

  MintLayout.encode(
    {
      mintAuthorityOption: 1,
      mintAuthority: AUTHORITY,
      supply: 1_000_000n,
      decimals: fixture.decimals,
      isInitialized: fixture.isInitialized ?? true,
      freezeAuthorityOption: 0,
      freezeAuthority: PublicKey.default,
    },
    data,
  );
  if (extensions.length === 0) {
    return data.subarray(0, MINT_SIZE);
  }

  data.writeUInt8(AccountType.Mint, ACCOUNT_SIZE);
  let offset = ACCOUNT_SIZE + ACCOUNT_TYPE_SIZE;
  for (const extension of extensions) {
    const length = getTypeLen(extension.type);
    data.writeUInt16LE(extension.type, offset);
    data.writeUInt16LE(length, offset + TYPE_SIZE);
    encodeExtensionValue(extension, data, offset + TYPE_SIZE + LENGTH_SIZE);
    offset += TYPE_SIZE + LENGTH_SIZE + length;
  }
  return data;
}

function encodeExtensionValue(extension: MintExtensionFixture, data: Buffer, offset: number): void {
  switch (extension.type) {
    case ExtensionType.ScaledUiAmountConfig:
      ScaledUiAmountConfigLayout.encode(
        {
          authority: AUTHORITY,
          multiplier: extension.multiplier,
          newMultiplierEffectiveTimestamp: extension.newMultiplierEffectiveTimestamp,
          newMultiplier: extension.newMultiplier,
        },
        data,
        offset,
      );
      return;
    case ExtensionType.PausableConfig:
      PausableConfigLayout.encode({ authority: AUTHORITY, paused: extension.paused }, data, offset);
      return;
    case ExtensionType.PermanentDelegate:
      PermanentDelegateLayout.encode({ delegate: extension.delegate }, data, offset);
      return;
    case ExtensionType.TransferHook:
      TransferHookLayout.encode(
        { authority: AUTHORITY, programId: extension.programId },
        data,
        offset,
      );
      return;
  }
}
