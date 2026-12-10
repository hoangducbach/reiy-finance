/**
 * Generates e2e/fixtures/solana.json: real on-chain account bytes and a real unsigned versioned
 * transaction for the mock upstream. The mock server is dependency-free, so the bytes are built
 * here once (with @solana/spl-token and @solana/web3.js) and committed.
 *
 * Run from the repository root, then format the output:
 *
 *   node e2e/scripts/generate-fixtures.ts && npx prettier --write e2e/fixtures/solana.json
 *
 * (Node >= 22.18 strips TypeScript types natively; on older 22.x add --experimental-strip-types.)
 *
 * Every key is derived from a fixed seed, so the output is identical on every run.
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import {
  ACCOUNT_SIZE,
  AccountLayout,
  AccountState,
  ExtensionType,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token';
import {
  Keypair,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';
import { getBase58Decoder } from '@solana/codecs-strings';
import { encodeMintAccountData } from '../../packages/solana/src/test-support/encode-mint.ts';
import type { MintFixture } from '../../packages/solana/src/test-support/encode-mint.ts';

const OUTPUT = new URL('../fixtures/solana.json', import.meta.url);
const USDC_MINT = new PublicKey('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v');
const MEMO_PROGRAM_ID = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');

function seed(label: string): Uint8Array {
  return createHash('sha256').update(`reiy-e2e:${label}`).digest();
}

/** A deterministic public key for a label. */
function key(label: string): PublicKey {
  return Keypair.fromSeed(seed(label)).publicKey;
}

/** Rent-exempt minimum for an account of `space` bytes (default rent parameters). */
function rentExemptLamports(space: number): number {
  return (128 + space) * 3480 * 2;
}

interface MintSpec {
  address: PublicKey;
  programId: PublicKey;
  fixture: MintFixture;
  description: string;
}

const xstockMint = key('xstock-mint');
const pausedMint = key('paused-mint');
const trader = key('wallet-trader');
const emptyWallet = key('wallet-empty');
/** Holds SOL for fees, so Jupiter (when JupiterZ is excluded) lets it pay its own way. */
const solPayer = key('wallet-sol-payer');
/**
 * Holds USDC but only 0.001 SOL, and the mock Jupiter builds it an order it pays fees for itself:
 * the BFF must refuse it (INSUFFICIENT_SOL_FOR_GAS) instead of asking the wallet to sign.
 */
const lowSol = key('wallet-low-sol');
const gaslessSponsor = key('jupiter-gasless-sponsor');

const mints: Record<string, MintSpec> = {
  usdc: {
    address: USDC_MINT,
    programId: TOKEN_PROGRAM_ID,
    fixture: { decimals: 6 },
    description: 'Legacy SPL Token mint shaped like USDC (6 decimals, no extensions).',
  },
  xstock: {
    address: xstockMint,
    programId: TOKEN_2022_PROGRAM_ID,
    fixture: {
      decimals: 8,
      extensions: [
        {
          type: ExtensionType.ScaledUiAmountConfig,
          multiplier: 1,
          newMultiplier: 1,
          newMultiplierEffectiveTimestamp: 0n,
        },
        { type: ExtensionType.PausableConfig, paused: false },
      ],
    },
    description:
      'Token-2022 mint shaped like an xStock: 8 decimals, ScaledUiAmount multiplier 1.0, not paused.',
  },
  paused: {
    address: pausedMint,
    programId: TOKEN_2022_PROGRAM_ID,
    fixture: {
      decimals: 8,
      extensions: [
        {
          type: ExtensionType.ScaledUiAmountConfig,
          multiplier: 1,
          newMultiplier: 1,
          newMultiplierEffectiveTimestamp: 0n,
        },
        { type: ExtensionType.PausableConfig, paused: true },
      ],
    },
    description: 'Token-2022 mint paused by its issuer (Pausable extension, paused = true).',
  },
};

function encodeTokenAccount(mint: PublicKey, owner: PublicKey, amount: bigint): Buffer {
  const data = Buffer.alloc(ACCOUNT_SIZE);
  AccountLayout.encode(
    {
      mint,
      owner,
      amount,
      delegateOption: 0,
      delegate: PublicKey.default,
      state: AccountState.Initialized,
      isNativeOption: 0,
      isNative: 0n,
      delegatedAmount: 0n,
      closeAuthorityOption: 0,
      closeAuthority: PublicKey.default,
    },
    data,
  );
  return data;
}

/** Token accounts held by the trader and low-SOL wallets (the empty wallet holds none). */
const holdings = [
  { owner: trader, mint: 'xstock', amount: 1_250_000_000n }, // 12.5 xStock (8 decimals)
  { owner: trader, mint: 'usdc', amount: 500_000_000n }, // 500 USDC (6 decimals)
  { owner: lowSol, mint: 'usdc', amount: 50_000_000n }, // 50 USDC
] as const;

/**
 * An unsigned v0 transaction shaped like a Jupiter order for `taker`. One Memo instruction keeps
 * it small; @solana/actions requires at least one instruction. With `feePayer` set (gasless), the
 * fee payer is the first signer and the taker the second; without it, the taker is the only one.
 */
function buildSwapTransaction(taker: PublicKey, feePayer?: PublicKey): string {
  const message = new TransactionMessage({
    payerKey: feePayer ?? taker,
    recentBlockhash: key('recent-blockhash').toBase58(),
    instructions: [
      new TransactionInstruction({
        programId: MEMO_PROGRAM_ID,
        keys: [{ pubkey: taker, isSigner: true, isWritable: false }],
        data: Buffer.from('reiy-e2e-swap', 'utf8'),
      }),
    ],
  }).compileToV0Message();
  return Buffer.from(new VersionedTransaction(message).serialize()).toString('base64');
}

const fixtures = {
  $comment: 'Generated by e2e/scripts/generate-fixtures.ts. Do not edit by hand.',
  programs: {
    token: TOKEN_PROGRAM_ID.toBase58(),
    token2022: TOKEN_2022_PROGRAM_ID.toBase58(),
  },
  mints: Object.fromEntries(
    Object.entries(mints).map(([name, spec]) => {
      const data = encodeMintAccountData(spec.fixture);
      return [
        name,
        {
          address: spec.address.toBase58(),
          description: spec.description,
          owner: spec.programId.toBase58(),
          decimals: spec.fixture.decimals,
          lamports: rentExemptLamports(data.length),
          space: data.length,
          dataBase64: data.toString('base64'),
        },
      ];
    }),
  ),
  wallets: {
    trader: trader.toBase58(),
    empty: emptyWallet.toBase58(),
    solPayer: solPayer.toBase58(),
    gaslessSponsor: gaslessSponsor.toBase58(),
    lowSol: lowSol.toBase58(),
  },
  /** SOL balances (`getBalance`); any other wallet holds 0 lamports. */
  lamports: {
    [trader.toBase58()]: 0,
    [solPayer.toBase58()]: 1_000_000_000, // 1 SOL
    [lowSol.toBase58()]: 1_000_000, // 0.001 SOL: below the BFF's 0.005 SOL fee floor
  },
  tokenAccounts: holdings.map(({ owner, mint, amount }) => {
    const spec = mints[mint]!;
    const address = getAssociatedTokenAddressSync(spec.address, owner, false, spec.programId);
    const data = encodeTokenAccount(spec.address, owner, amount);
    return {
      address: address.toBase58(),
      mint: spec.address.toBase58(),
      owner: owner.toBase58(),
      programId: spec.programId.toBase58(),
      amount: amount.toString(),
      decimals: spec.fixture.decimals,
      lamports: rentExemptLamports(data.length),
      space: data.length,
      dataBase64: data.toString('base64'),
    };
  }),
  /** Not a token mint and not an account: getAccountInfo returns null for it. */
  unknownMint: key('unknown-mint').toBase58(),
  /** Gasless order for the trader: two required signers (sponsor, then trader). */
  swapTransactionBase64: buildSwapTransaction(trader, gaslessSponsor),
  /** Order the SOL payer pays for itself: one required signer (the SOL payer). */
  selfPaidSwapTransactionBase64: buildSwapTransaction(solPayer),
  /** Order the low-SOL wallet would pay for itself (the BFF never returns it). */
  lowSolSwapTransactionBase64: buildSwapTransaction(lowSol),
  /** Signature the mock /execute returns on success (64 deterministic bytes, base58). */
  executeSignature: getBase58Decoder().decode(
    Buffer.concat([seed('signature-a'), seed('signature-b')]),
  ),
};

writeFileSync(OUTPUT, `${JSON.stringify(fixtures, null, 2)}\n`);
console.log(`Wrote ${OUTPUT.pathname}`);
