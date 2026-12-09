import { TOKEN_2022_PROGRAM_ID as CORE_TOKEN_2022_PROGRAM_ID } from '@reiy/core';
import { ExtensionType, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from '@solana/spl-token';
import { PublicKey, SystemProgram } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import { decodeMintAccount, parseMintAddress } from './decode.js';
import { NotAMintAccountError } from './errors.js';
import { InvalidMintAddressError } from './errors.js';
import { encodeMintAccountData, fixedKey } from './test-support/encode-mint.js';

const MINT = fixedKey(1).toBase58();
const DELEGATE = fixedKey(2);
const HOOK_PROGRAM = fixedKey(3);

describe('parseMintAddress', () => {
  it('returns the public key for a valid address', () => {
    expect(parseMintAddress(MINT).equals(fixedKey(1))).toBe(true);
  });

  it.each([
    ['an empty string', ''],
    ['a non-base58 character', '0OIl' + MINT.slice(4)],
    ['a too-short key', '1111'],
    ['a too-long key', MINT + MINT],
  ])('rejects %s', (_label, value) => {
    expect(() => parseMintAddress(value)).toThrow(InvalidMintAddressError);
  });
});

describe('decodeMintAccount', () => {
  it('uses the same Token-2022 program id as @reiy/core', () => {
    expect(TOKEN_2022_PROGRAM_ID.toBase58()).toBe(CORE_TOKEN_2022_PROGRAM_ID);
  });

  it('decodes a legacy SPL Token mint with no extensions and multiplier data absent', () => {
    const data = encodeMintAccountData({ decimals: 6 });
    expect(data.length).toBe(82);

    expect(decodeMintAccount(MINT, { owner: TOKEN_PROGRAM_ID, data })).toEqual({
      mint: MINT,
      isToken2022: false,
      decimals: 6,
      paused: false,
      scaledUiAmount: null,
      permanentDelegate: null,
      transferHookProgramId: null,
    });
  });

  it('decodes a Token-2022 mint without extensions', () => {
    const data = encodeMintAccountData({ decimals: 9 });

    expect(decodeMintAccount(MINT, { owner: TOKEN_2022_PROGRAM_ID, data })).toEqual({
      mint: MINT,
      isToken2022: true,
      decimals: 9,
      paused: false,
      scaledUiAmount: null,
      permanentDelegate: null,
      transferHookProgramId: null,
    });
  });

  it('decodes a Token-2022 mint with all four RWA extensions', () => {
    const data = encodeMintAccountData({
      decimals: 8,
      extensions: [
        {
          type: ExtensionType.ScaledUiAmountConfig,
          multiplier: 1.5,
          newMultiplier: 3.25,
          newMultiplierEffectiveTimestamp: 1_800_000_000n,
        },
        { type: ExtensionType.PausableConfig, paused: true },
        { type: ExtensionType.PermanentDelegate, delegate: DELEGATE },
        { type: ExtensionType.TransferHook, programId: HOOK_PROGRAM },
      ],
    });

    expect(decodeMintAccount(MINT, { owner: TOKEN_2022_PROGRAM_ID, data })).toEqual({
      mint: MINT,
      isToken2022: true,
      decimals: 8,
      paused: true,
      scaledUiAmount: {
        multiplier: 1.5,
        newMultiplier: 3.25,
        newMultiplierEffectiveTimestamp: 1_800_000_000n,
      },
      permanentDelegate: DELEGATE.toBase58(),
      transferHookProgramId: HOOK_PROGRAM.toBase58(),
    });
  });

  // Live NVDAx and NVDAon mints (2026-12-09) carry both extensions with the all-zero address,
  // which means "not set": they have no transfer hook program and no permanent delegate.
  it('reports an unset (default-address) transfer hook and permanent delegate as null', () => {
    const data = encodeMintAccountData({
      decimals: 8,
      extensions: [
        { type: ExtensionType.PermanentDelegate, delegate: PublicKey.default },
        { type: ExtensionType.TransferHook, programId: PublicKey.default },
      ],
    });

    const state = decodeMintAccount(MINT, { owner: TOKEN_2022_PROGRAM_ID, data });
    expect(state.transferHookProgramId).toBeNull();
    expect(state.permanentDelegate).toBeNull();
  });

  it('decodes an unpaused PausableConfig as not paused', () => {
    const data = encodeMintAccountData({
      decimals: 8,
      extensions: [{ type: ExtensionType.PausableConfig, paused: false }],
    });

    const state = decodeMintAccount(MINT, { owner: TOKEN_2022_PROGRAM_ID, data });
    expect(state.paused).toBe(false);
    expect(state.scaledUiAmount).toBeNull();
  });

  it('throws naming the mint when the owner is not a token program', () => {
    const data = encodeMintAccountData({ decimals: 6 });

    expect(() => decodeMintAccount(MINT, { owner: SystemProgram.programId, data })).toThrow(
      new RegExp(`${MINT} is not a token mint: owner`),
    );
    expect(() => decodeMintAccount(MINT, { owner: SystemProgram.programId, data })).toThrow(
      NotAMintAccountError,
    );
  });

  it('throws naming the mint when the data is not a mint account', () => {
    const data = Buffer.alloc(10);

    expect(() => decodeMintAccount(MINT, { owner: TOKEN_PROGRAM_ID, data })).toThrow(
      new RegExp(`${MINT} is not a token mint: data is not a valid mint`),
    );
  });

  it('throws naming the mint when a Token-2022 account is tagged as a token account', () => {
    const data = encodeMintAccountData({
      decimals: 8,
      extensions: [{ type: ExtensionType.PausableConfig, paused: false }],
    });
    data[165] = 2; // AccountType.Account

    expect(() => decodeMintAccount(MINT, { owner: TOKEN_2022_PROGRAM_ID, data })).toThrow(
      new RegExp(`${MINT} is not a token mint: data is not a valid mint`),
    );
  });

  it('throws naming the mint when the mint is not initialized', () => {
    const data = encodeMintAccountData({ decimals: 6, isInitialized: false });

    expect(() => decodeMintAccount(MINT, { owner: TOKEN_PROGRAM_ID, data })).toThrow(
      NotAMintAccountError,
    );
    expect(() => decodeMintAccount(MINT, { owner: TOKEN_PROGRAM_ID, data })).toThrow(
      'the mint is not initialized',
    );
  });

  it('rejects an invalid mint address', () => {
    const data = encodeMintAccountData({ decimals: 6 });

    expect(() => decodeMintAccount('not-a-key', { owner: TOKEN_PROGRAM_ID, data })).toThrow(
      InvalidMintAddressError,
    );
  });

  it('accepts an owner given as an equal but distinct PublicKey instance', () => {
    const data = encodeMintAccountData({ decimals: 6 });
    const owner = new PublicKey(TOKEN_PROGRAM_ID.toBase58());

    expect(decodeMintAccount(MINT, { owner, data }).isToken2022).toBe(false);
  });
});
