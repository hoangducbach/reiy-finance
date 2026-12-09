import { UpstreamError } from '@reiy/core';
import type { TokenSafetyReport } from '@reiy/core';
import { Connection } from '@solana/web3.js';
import type { AccountInfo } from '@solana/web3.js';
import { decodeMintAccount, parseMintAddress } from './decode.js';
import { MintAccountNotFoundError } from './errors.js';
import { evaluateMintSafety } from './safety.js';

/** The only Connection method the guard uses, so tests can pass a fake. */
export type MintAccountReader = Pick<Connection, 'getAccountInfo'>;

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

  if (!account) {
    throw new MintAccountNotFoundError(mint);
  }

  const state = decodeMintAccount(mint, account);
  return evaluateMintSafety(state, Math.floor(now() / 1000));
}
