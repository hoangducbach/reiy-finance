import { UpstreamError } from '@reiy/core';
import { ExtensionType, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from '@solana/spl-token';
import { Connection, PublicKey } from '@solana/web3.js';
import type { AccountInfo } from '@solana/web3.js';
import { describe, expect, it, vi } from 'vitest';
import {
  InvalidMintAddressError,
  MintAccountNotFoundError,
  NotAMintAccountError,
} from './errors.js';
import { createConnection, inspectRwaMintSafety, inspectRwaMintSafetyMany } from './inspect.js';
import type { MintAccountReader, MultipleMintAccountReader } from './inspect.js';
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

describe('inspectRwaMintSafetyMany', () => {
  /** A distinct valid address per index, beyond the 255 that fixedKey offers. */
  const keyAt = (index: number): string => {
    const bytes = new Uint8Array(32).fill(9);
    bytes[0] = index & 0xff;
    bytes[1] = index >> 8;
    return new PublicKey(bytes).toBase58();
  };

  const legacy = () => account(TOKEN_PROGRAM_ID, encodeMintAccountData({ decimals: 6 }));

  function fakeBatchConnection(impl: MultipleMintAccountReader['getMultipleAccountsInfo']) {
    const getMultipleAccountsInfo =
      vi.fn<MultipleMintAccountReader['getMultipleAccountsInfo']>(impl);
    return {
      connection: { getMultipleAccountsInfo } satisfies MultipleMintAccountReader,
      getMultipleAccountsInfo,
    };
  }

  it('reads at most 100 accounts per request, one request at a time, with confirmed commitment', async () => {
    const mints = Array.from({ length: 250 }, (_, i) => keyAt(i));
    let inFlight = 0;
    let maxInFlight = 0;
    const { connection, getMultipleAccountsInfo } = fakeBatchConnection(async (keys) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await Promise.resolve();
      inFlight -= 1;
      return keys.map(legacy);
    });

    const results = await inspectRwaMintSafetyMany(connection, mints);

    expect(getMultipleAccountsInfo.mock.calls.map(([keys]) => keys.length)).toEqual([100, 100, 50]);
    expect(getMultipleAccountsInfo.mock.calls.every(([, c]) => c === 'confirmed')).toBe(true);
    expect(
      getMultipleAccountsInfo.mock.calls.flatMap(([keys]) => keys.map((k) => k.toBase58())),
    ).toEqual(mints);
    expect(maxInFlight).toBe(1);
    expect([...results.keys()]).toEqual(mints);
    expect([...results.values()].every((r) => r.ok && r.report.canTrade)).toBe(true);
  });

  // Regression: QuickNode's free plan answers 413 -32615 "getMultipleAccounts is limited to a 5
  // range" for larger batches; production then had no safety report for any token.
  it('shrinks the batch to the limit an RPC plan reports and remembers it', async () => {
    const mints = Array.from({ length: 12 }, (_, i) => keyAt(i));
    const limitError = new Error(
      '413 Request Entity Too Large: {"jsonrpc":"2.0","error":{"code":-32615,"message":"getMultipleAccounts is limited to a 5 range, upgrade from discover plan"}}',
    );
    const { connection, getMultipleAccountsInfo } = fakeBatchConnection(async (keys) => {
      if (keys.length > 5) throw limitError;
      return keys.map(legacy);
    });

    const first = await inspectRwaMintSafetyMany(connection, mints);
    expect([...first.values()].every((r) => r.ok)).toBe(true);
    expect(getMultipleAccountsInfo.mock.calls.map(([keys]) => keys.length)).toEqual([12, 5, 5, 2]);

    getMultipleAccountsInfo.mockClear();
    const second = await inspectRwaMintSafetyMany(connection, mints);
    expect([...second.values()].every((r) => r.ok)).toBe(true);
    expect(getMultipleAccountsInfo.mock.calls.map(([keys]) => keys.length)).toEqual([5, 5, 2]);
  });

  it('gives the same reports as the single-mint read', async () => {
    const data = encodeMintAccountData({
      decimals: 8,
      extensions: [
        {
          type: ExtensionType.ScaledUiAmountConfig,
          multiplier: 1,
          newMultiplier: 2,
          newMultiplierEffectiveTimestamp: BigInt(EFFECTIVE_TS),
        },
        { type: ExtensionType.PausableConfig, paused: true },
        { type: ExtensionType.PermanentDelegate, delegate: fixedKey(2) },
        { type: ExtensionType.TransferHook, programId: fixedKey(3) },
      ],
    });
    const byMint: Record<string, AccountInfo<Buffer>> = {
      [MINT]: account(TOKEN_2022_PROGRAM_ID, data),
      [fixedKey(4).toBase58()]: legacy(),
    };
    const now = () => (EFFECTIVE_TS - 600) * 1000;
    const single = fakeConnection(async (key) => byMint[key.toBase58()] ?? null);
    const batch = fakeBatchConnection(async (keys) =>
      keys.map((k) => byMint[k.toBase58()] ?? null),
    );

    const results = await inspectRwaMintSafetyMany(batch.connection, Object.keys(byMint), now);

    for (const mint of Object.keys(byMint)) {
      expect(results.get(mint)).toEqual({
        ok: true,
        report: await inspectRwaMintSafety(single.connection, mint, now),
      });
    }
  });

  it('reports missing accounts and non-mint accounts per mint', async () => {
    const missing = fixedKey(5).toBase58();
    const wallet = fixedKey(6).toBase58();
    const { connection } = fakeBatchConnection(async (keys) =>
      keys.map((k) => {
        if (k.toBase58() === missing) return null;
        if (k.toBase58() === wallet)
          return account(fixedKey(7), encodeMintAccountData({ decimals: 6 }));
        return legacy();
      }),
    );

    const results = await inspectRwaMintSafetyMany(connection, [MINT, missing, wallet]);

    expect(results.get(MINT)).toMatchObject({ ok: true });
    const notFound = results.get(missing);
    expect(notFound?.ok === false && notFound.error).toBeInstanceOf(MintAccountNotFoundError);
    const notMint = results.get(wallet);
    expect(notMint?.ok === false && notMint.error).toBeInstanceOf(NotAMintAccountError);
  });

  it('rejects invalid addresses before any RPC call and reads duplicates once', async () => {
    const { connection, getMultipleAccountsInfo } = fakeBatchConnection(async (keys) =>
      keys.map(legacy),
    );

    const onlyInvalid = await inspectRwaMintSafetyMany(connection, ['not a mint!']);
    expect(getMultipleAccountsInfo).not.toHaveBeenCalled();
    const invalid = onlyInvalid.get('not a mint!');
    expect(invalid?.ok === false && invalid.error).toBeInstanceOf(InvalidMintAddressError);

    const mixed = await inspectRwaMintSafetyMany(connection, [MINT, 'bad', MINT]);
    expect(getMultipleAccountsInfo).toHaveBeenCalledTimes(1);
    expect(getMultipleAccountsInfo.mock.calls[0]?.[0].map((k) => k.toBase58())).toEqual([MINT]);
    expect(mixed.size).toBe(2);
    expect(mixed.get(MINT)).toMatchObject({ ok: true });
    expect(mixed.get('bad')).toMatchObject({ ok: false });
  });

  it('fails every mint of a failed request with UpstreamError and keeps the other requests', async () => {
    const mints = Array.from({ length: 150 }, (_, i) => keyAt(i));
    const cause = new Error('429 Too Many Requests');
    const { connection } = fakeBatchConnection(async (keys) => {
      if (keys.length === 50) throw cause;
      return keys.map(legacy);
    });

    const results = await inspectRwaMintSafetyMany(connection, mints);

    const failed = mints.slice(100).map((mint) => results.get(mint));
    for (const result of failed) {
      expect(result?.ok).toBe(false);
      const error = result?.ok === false ? result.error : null;
      expect(error).toBeInstanceOf(UpstreamError);
      expect(error).toMatchObject({ service: 'solana-rpc', status: null, cause });
      expect(error?.message).toContain('429 Too Many Requests');
    }
    expect(mints.slice(0, 100).every((mint) => results.get(mint)?.ok)).toBe(true);
  });

  it('fails a request whose answer does not match the accounts asked for', async () => {
    const { connection } = fakeBatchConnection(async () => []);

    const result = (await inspectRwaMintSafetyMany(connection, [MINT])).get(MINT);

    expect(result?.ok === false && result.error).toBeInstanceOf(UpstreamError);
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
