import { UpstreamError } from '@reiy/core';
import type { TokenSafetyReport } from '@reiy/core';
import { Connection } from '@solana/web3.js';
import type { AccountInfo, PublicKey } from '@solana/web3.js';
import { decodeMintAccount, parseMintAddress } from './decode.js';
import { MintAccountNotFoundError } from './errors.js';
import { evaluateMintSafety } from './safety.js';

/** The only Connection method the guard uses, so tests can pass a fake. */
export type MintAccountReader = Pick<Connection, 'getAccountInfo'>;

/** The only Connection method the batched guard uses, so tests can pass a fake. */
export type MultipleMintAccountReader = Pick<Connection, 'getMultipleAccountsInfo'>;

/** Most accounts one `getMultipleAccountsInfo` request may name (Solana RPC limit). */
export const MAX_ACCOUNTS_PER_REQUEST = 100;

/** One mint's outcome in a batched read: its report, or the error the single read would throw. */
export type MintSafetyResult =
  { ok: true; report: TokenSafetyReport } | { ok: false; error: Error };

/** Creates a web3.js Connection with the 'confirmed' commitment used by the guard. */
export function createConnection(rpcUrl: string): Connection {
  return new Connection(rpcUrl, 'confirmed');
}

/**
 * Reads a mint live from RPC and reports whether it can be traded right now (spec §2.2).
 *
 * @throws InvalidMintAddressError when `mint` is not a valid base58 address (before any RPC call).
 * @throws UpstreamError('solana-rpc') when the RPC request fails.
 * @throws MintAccountNotFoundError when the account does not exist.
 * @throws Error when the account is not a token mint.
 */
export async function inspectRwaMintSafety(
  connection: MintAccountReader,
  mint: string,
  now: () => number = Date.now,
): Promise<TokenSafetyReport> {
  const mintPubkey = parseMintAddress(mint);

  let account: AccountInfo<Buffer> | null;
  try {
    account = await connection.getAccountInfo(mintPubkey, 'confirmed');
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new UpstreamError('solana-rpc', null, `getAccountInfo(${mint}) failed: ${detail}`, {
      cause: err,
    });
  }

  return evaluateAccount(mint, account, now);
}

/**
 * Reads many mints with `getMultipleAccountsInfo` ('confirmed', at most
 * {@link MAX_ACCOUNTS_PER_REQUEST} per request, or fewer when the RPC plan reports a smaller cap,
 * one request at a time) and reports each like
 * {@link inspectRwaMintSafety}. One request per 100 mints instead of one per mint keeps a
 * watchlist refresh within RPC rate limits. Never rejects: each mint gets its own result.
 *
 * Per-mint errors: InvalidMintAddressError (never sent to the RPC), MintAccountNotFoundError,
 * NotAMintAccountError or a decode Error, and UpstreamError('solana-rpc') for every mint of a
 * request that failed. Duplicate mints are read once.
 */
export async function inspectRwaMintSafetyMany(
  connection: MultipleMintAccountReader,
  mints: readonly string[],
  now: () => number = Date.now,
): Promise<Map<string, MintSafetyResult>> {
  const results = new Map<string, MintSafetyResult>();
  const valid: { mint: string; pubkey: PublicKey }[] = [];
  for (const mint of new Set(mints)) {
    try {
      valid.push({ mint, pubkey: parseMintAddress(mint) });
    } catch (error) {
      results.set(mint, { ok: false, error: asError(error) });
    }
  }

  let start = 0;
  while (start < valid.length) {
    const size = batchLimits.get(connection) ?? MAX_ACCOUNTS_PER_REQUEST;
    const chunk = valid.slice(start, start + size);
    let accounts: (AccountInfo<Buffer> | null)[];
    try {
      accounts = await connection.getMultipleAccountsInfo(
        chunk.map(({ pubkey }) => pubkey),
        'confirmed',
      );
      if (accounts.length !== chunk.length) {
        throw new Error(`expected ${chunk.length} accounts, got ${accounts.length}`);
      }
    } catch (err) {
      const limit = reportedBatchLimit(err);
      if (limit !== null && limit < chunk.length) {
        // The plan caps the batch (QuickNode's free plan allows 5): remember it, retry smaller.
        batchLimits.set(connection, limit);
        continue;
      }
      start += chunk.length;
      const detail = err instanceof Error ? err.message : String(err);
      const error = new UpstreamError(
        'solana-rpc',
        null,
        `getMultipleAccountsInfo(${chunk.length} mints) failed: ${detail}`,
        { cause: err },
      );
      for (const { mint } of chunk) results.set(mint, { ok: false, error });
      continue;
    }
    start += chunk.length;
    for (const [index, { mint }] of chunk.entries()) {
      try {
        results.set(mint, {
          ok: true,
          report: evaluateAccount(mint, accounts[index] ?? null, now),
        });
      } catch (error) {
        results.set(mint, { ok: false, error: asError(error) });
      }
    }
  }
  return results;
}

/** Batch caps learned from RPC errors, per connection (one provider plan per connection). */
const batchLimits = new WeakMap<MultipleMintAccountReader, number>();

/**
 * The account limit an RPC error reports, if any. QuickNode answers HTTP 413 with
 * `-32615 "getMultipleAccounts is limited to a 5 range"` on plans with a small cap.
 */
function reportedBatchLimit(error: unknown): number | null {
  const message = error instanceof Error ? error.message : String(error);
  const match = /limited to an? (\d+) range/i.exec(message);
  if (!match?.[1]) return null;
  const limit = Number(match[1]);
  return Number.isInteger(limit) && limit >= 1 ? limit : null;
}

function evaluateAccount(
  mint: string,
  account: AccountInfo<Buffer> | null,
  now: () => number,
): TokenSafetyReport {
  if (!account) {
    throw new MintAccountNotFoundError(mint);
  }
  const state = decodeMintAccount(mint, account);
  return evaluateMintSafety(state, Math.floor(now() / 1000));
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}
