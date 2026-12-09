import { UpstreamError } from '@reiy/core';
import { ExtensionType, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from '@solana/spl-token';
import { Connection } from '@solana/web3.js';
import type { AccountInfo } from '@solana/web3.js';
import { describe, expect, it, vi } from 'vitest';
import { InvalidMintAddressError, MintAccountNotFoundError } from './errors.js';
import { createConnection, inspectRwaMintSafety } from './inspect.js';
import type { MintAccountReader } from './inspect.js';
import { encodeMintAccountData, fixedKey } from './test-support/encode-mint.js';

const MINT = fixedKey(1).toBase58();
const EFFECTIVE_TS = 1_800_000_000;

function fakeConnection(impl: MintAccountReader['getAccountInfo']) {
  const getAccountInfo = vi.fn<MintAccountReader['getAccountInfo']>(impl);
  return { connection: { getAccountInfo } satisfies MintAccountReader, getAccountInfo };
}

function account(owner: AccountInfo<Buffer>['owner'], data: Buffer): AccountInfo<Buffer> {
  return { owner, data, executable: false, lamports: 1_461_600 };
}

describe('inspectRwaMintSafety', () => {
  it('reads the mint with confirmed commitment and evaluates it at the injected time', async () => {
    const data = encodeMintAccountData({
      decimals: 8,
      extensions: [
        {
          type: ExtensionType.ScaledUiAmountConfig,
          multiplier: 1,
          newMultiplier: 2,
          newMultiplierEffectiveTimestamp: BigInt(EFFECTIVE_TS),
        },
        { type: ExtensionType.PausableConfig, paused: false },
        { type: ExtensionType.PermanentDelegate, delegate: fixedKey(2) },
        { type: ExtensionType.TransferHook, programId: fixedKey(3) },
      ],
    });
    const { connection, getAccountInfo } = fakeConnection(async () =>
      account(TOKEN_2022_PROGRAM_ID, data),
    );

    // 600 s before the change, plus a sub-second remainder that must be floored.
    const report = await inspectRwaMintSafety(
      connection,
      MINT,
      () => (EFFECTIVE_TS - 600) * 1000 + 999,
    );

    expect(getAccountInfo).toHaveBeenCalledTimes(1);
    const [pubkey, commitment] = getAccountInfo.mock.calls[0] ?? [];
    expect(pubkey?.toBase58()).toBe(MINT);
    expect(commitment).toBe('confirmed');
    expect(report).toEqual({
      mint: MINT,
      isToken2022: true,
      decimals: 8,
      isPaused: false,
      inMultiplierTransitionWindow: true,
      activeMultiplier: 1,
      permanentDelegate: fixedKey(2).toBase58(),
      transferHookProgramId: fixedKey(3).toBase58(),
      canTrade: false,
      blockReason: 'MULTIPLIER_TRANSITION_WINDOW',
    });
  });

  it('reports a legacy SPL Token mint as tradable', async () => {
    const data = encodeMintAccountData({ decimals: 6 });
    const { connection } = fakeConnection(async () => account(TOKEN_PROGRAM_ID, data));

    const report = await inspectRwaMintSafety(connection, MINT, () => EFFECTIVE_TS * 1000);

    expect(report).toEqual({
      mint: MINT,
      isToken2022: false,
      decimals: 6,
      isPaused: false,
      inMultiplierTransitionWindow: false,
      activeMultiplier: 1,
      permanentDelegate: null,
      transferHookProgramId: null,
      canTrade: true,
    });
  });

  it('uses Date.now by default', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(EFFECTIVE_TS * 1000);
    const data = encodeMintAccountData({
      decimals: 8,
      extensions: [
        {
          type: ExtensionType.ScaledUiAmountConfig,
          multiplier: 1,
          newMultiplier: 2,
          newMultiplierEffectiveTimestamp: BigInt(EFFECTIVE_TS),
        },
      ],
    });
    const { connection } = fakeConnection(async () => account(TOKEN_2022_PROGRAM_ID, data));

    const report = await inspectRwaMintSafety(connection, MINT);

    expect(report.activeMultiplier).toBe(2);
    expect(report.inMultiplierTransitionWindow).toBe(true);
  });

  it('throws MintAccountNotFoundError when the account does not exist', async () => {
    const { connection } = fakeConnection(async () => null);

    const promise = inspectRwaMintSafety(connection, MINT);

    await expect(promise).rejects.toBeInstanceOf(MintAccountNotFoundError);
    await expect(promise).rejects.toThrow(`Mint account not found: ${MINT}`);
  });

  it('wraps RPC failures in UpstreamError("solana-rpc")', async () => {
    const cause = new Error('429 Too Many Requests');
    const { connection } = fakeConnection(async () => {
      throw cause;
    });

    const error: unknown = await inspectRwaMintSafety(connection, MINT).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(UpstreamError);
    expect(error).toMatchObject({ service: 'solana-rpc', status: null, cause });
    expect((error as Error).message).toContain('429 Too Many Requests');
    expect((error as Error).message).toContain(MINT);
  });

  it('rejects an invalid mint address before calling the RPC', async () => {
    const { connection, getAccountInfo } = fakeConnection(async () => null);

    await expect(inspectRwaMintSafety(connection, 'not a mint!')).rejects.toBeInstanceOf(
      InvalidMintAddressError,
    );
    expect(getAccountInfo).not.toHaveBeenCalled();
  });

  it('propagates decode errors for accounts that are not mints', async () => {
    const { connection } = fakeConnection(async () =>
      account(fixedKey(7), encodeMintAccountData({ decimals: 6 })),
    );

    await expect(inspectRwaMintSafety(connection, MINT)).rejects.toThrow(MINT);
  });
});

describe('createConnection', () => {
  it('creates a Connection with confirmed commitment', () => {
    const connection = createConnection('https://api.mainnet-beta.solana.com');

    expect(connection).toBeInstanceOf(Connection);
    expect(connection.commitment).toBe('confirmed');
    expect(connection.rpcEndpoint).toBe('https://api.mainnet-beta.solana.com');
  });
});
