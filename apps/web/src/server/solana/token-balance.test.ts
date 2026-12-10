import { UpstreamError } from '@reiy/core';
import { findAssociatedTokenAddress } from '@reiy/solana';
import { PublicKey } from '@solana/web3.js';
import { describe, expect, it, vi } from 'vitest';
import { getLamportBalance, getTokenRawBalance } from './token-balance';
import type { TokenBalanceReader } from './token-balance';

const OWNER = new PublicKey(new Uint8Array(32).fill(1)).toBase58();
const MINT = new PublicKey(new Uint8Array(32).fill(2)).toBase58();
const OTHER_MINT = new PublicKey(new Uint8Array(32).fill(3)).toBase58();
const ATA_2022 = findAssociatedTokenAddress(OWNER, MINT, true);
const ATA_LEGACY = findAssociatedTokenAddress(OWNER, MINT, false);
const T22 = { isToken2022: true };

function tokenAccount(
  amount: unknown,
  options: { mint?: string; state?: string; pubkey?: PublicKey } = {},
) {
  return {
    pubkey: options.pubkey ?? new PublicKey(ATA_2022),
    account: {
      data: {
        program: 'spl-token-2022',
        parsed: {
          type: 'account',
          info: {
            mint: options.mint ?? MINT,
            owner: OWNER,
            state: options.state ?? 'initialized',
            tokenAmount: { amount, decimals: 8, uiAmount: null, uiAmountString: '0' },
          },
        },
        space: 165,
      },
      executable: false,
      lamports: 2_039_280,
      owner: PublicKey.default,
    },
  };
}

function reader(accounts: unknown[]) {
  const getParsedTokenAccountsByOwner = vi.fn(async () => ({
    context: { slot: 1 },
    value: accounts,
  }));
  return {
    connection: { getParsedTokenAccountsByOwner } as unknown as TokenBalanceReader,
    getParsedTokenAccountsByOwner,
  };
}

describe('getTokenRawBalance', () => {
  it('reads by owner and mint with confirmed commitment', async () => {
    const { connection, getParsedTokenAccountsByOwner } = reader([tokenAccount('5')]);
    await expect(getTokenRawBalance(connection, OWNER, MINT, T22)).resolves.toBe(5n);
    expect(getParsedTokenAccountsByOwner).toHaveBeenCalledTimes(1);
    const [owner, filter, commitment] = getParsedTokenAccountsByOwner.mock.calls[0] as unknown as [
      PublicKey,
      { mint: PublicKey },
      string,
    ];
    expect(owner.toBase58()).toBe(OWNER);
    expect(filter.mint.toBase58()).toBe(MINT);
    expect(Object.keys(filter)).toEqual(['mint']);
    expect(commitment).toBe('confirmed');
  });

  it('reads only the associated token account, ignoring other accounts of the mint', async () => {
    const { connection } = reader([
      tokenAccount('900', { pubkey: PublicKey.unique() }),
      tokenAccount('7'),
      tokenAccount('500', { pubkey: PublicKey.unique() }),
    ]);
    await expect(getTokenRawBalance(connection, OWNER, MINT, T22)).resolves.toBe(7n);
  });

  it('keeps amounts beyond the safe integer range exact', async () => {
    const { connection } = reader([tokenAccount('18446744073709551615')]);
    await expect(getTokenRawBalance(connection, OWNER, MINT, T22)).resolves.toBe(
      18_446_744_073_709_551_615n,
    );
  });

  it('uses the legacy SPL Token ATA for legacy mints', async () => {
    const { connection } = reader([
      tokenAccount('3', { pubkey: new PublicKey(ATA_2022) }),
      tokenAccount('11', { pubkey: new PublicKey(ATA_LEGACY) }),
    ]);
    await expect(getTokenRawBalance(connection, OWNER, MINT, { isToken2022: false })).resolves.toBe(
      11n,
    );
  });

  it('returns 0 when the owner only holds the mint outside the ATA', async () => {
    const { connection } = reader([tokenAccount('42', { pubkey: PublicKey.unique() })]);
    await expect(getTokenRawBalance(connection, OWNER, MINT, T22)).resolves.toBe(0n);
  });

  it('returns 0 when the owner has no token account', async () => {
    const { connection } = reader([]);
    await expect(getTokenRawBalance(connection, OWNER, MINT, T22)).resolves.toBe(0n);
  });

  it('returns 0 when the ATA is frozen, since its tokens cannot move', async () => {
    const { connection } = reader([tokenAccount('100', { state: 'frozen' })]);
    await expect(getTokenRawBalance(connection, OWNER, MINT, T22)).resolves.toBe(0n);
  });

  it('wraps RPC failures in UpstreamError', async () => {
    const connection = {
      getParsedTokenAccountsByOwner: vi.fn(async () => {
        throw new Error('connection refused');
      }),
    } as unknown as TokenBalanceReader;
    const error = await getTokenRawBalance(connection, OWNER, MINT, T22).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UpstreamError);
    expect((error as UpstreamError).service).toBe('solana-rpc');
  });

  it.each([
    ['a non-integer amount', [tokenAccount('1.5')]],
    ['a negative amount', [tokenAccount('-1')]],
    ['a numeric amount', [tokenAccount(5)]],
    ['an account of another mint', [tokenAccount('5', { mint: OTHER_MINT })]],
    ['an unparsed account', [{ pubkey: PublicKey.default, account: { data: Buffer.alloc(0) } }]],
    ['a null entry', [null]],
  ])('rejects %s as an upstream error', async (_label, accounts) => {
    const { connection } = reader(accounts);
    await expect(getTokenRawBalance(connection, OWNER, MINT, T22)).rejects.toBeInstanceOf(
      UpstreamError,
    );
  });
});

describe('getLamportBalance', () => {
  it('reads the confirmed SOL balance of the owner as a bigint', async () => {
    const getBalance = vi.fn(async () => 1_234_567);
    await expect(getLamportBalance({ getBalance }, OWNER)).resolves.toBe(1_234_567n);
    const [owner, commitment] = getBalance.mock.calls[0] as unknown as [PublicKey, string];
    expect(owner.toBase58()).toBe(OWNER);
    expect(commitment).toBe('confirmed');
  });

  it('wraps an RPC failure in UpstreamError', async () => {
    const getBalance = vi.fn(async () => {
      throw new Error('429 Too Many Requests');
    });
    await expect(getLamportBalance({ getBalance }, OWNER)).rejects.toBeInstanceOf(UpstreamError);
  });

  it.each([-1, 1.5, Number.NaN, '5'])('rejects the unexpected value %j', async (value) => {
    const getBalance = vi.fn(async () => value as number);
    await expect(getLamportBalance({ getBalance }, OWNER)).rejects.toBeInstanceOf(UpstreamError);
  });
});
