import { UpstreamError } from '@reiy/core';
import { findAssociatedTokenAddress } from '@reiy/solana';
import { PublicKey } from '@solana/web3.js';
import type { Connection } from '@solana/web3.js';

/** The only Connection method the balance reader uses, so tests can pass a fake. */
export type TokenBalanceReader = Pick<Connection, 'getParsedTokenAccountsByOwner'>;

/** The only Connection method {@link getLamportBalance} uses. */
export type LamportBalanceReader = Pick<Connection, 'getBalance'>;

const RPC_SERVICE = 'solana-rpc';
const RAW_AMOUNT = /^\d+$/;

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Raw on-chain balance (base units, before any Scaled UI multiplier) of `owner`'s associated
 * token account (ATA) for `mint`.
 *
 * Only the ATA counts: Jupiter spends from it, so tokens in other accounts of the same mint
 * cannot be sold through the router, and counting them would let a sell exceed what the swap can
 * spend and fail on chain. A frozen ATA counts as 0 (its tokens cannot move), and so does a
 * missing one.
 *
 * Reads with the `confirmed` commitment, the same as the Token2022SafetyGuard.
 *
 * @throws UpstreamError('solana-rpc') when the RPC call fails or returns an unexpected shape.
 * @throws Error when `owner` or `mint` is not a valid address (callers validate them first).
 */
export async function getTokenRawBalance(
  connection: TokenBalanceReader,
  owner: string,
  mint: string,
  options: { isToken2022: boolean },
): Promise<bigint> {
  const ownerKey = new PublicKey(owner);
  const mintKey = new PublicKey(mint);
  const ata = findAssociatedTokenAddress(owner, mint, options.isToken2022);

  let accounts: Awaited<ReturnType<TokenBalanceReader['getParsedTokenAccountsByOwner']>>['value'];
  try {
    const response = await connection.getParsedTokenAccountsByOwner(
      ownerKey,
      { mint: mintKey },
      'confirmed',
    );
    accounts = response.value;
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new UpstreamError(
      RPC_SERVICE,
      null,
      `getParsedTokenAccountsByOwner(${owner}, ${mint}) failed: ${detail}`,
      { cause: err },
    );
  }
  if (!Array.isArray(accounts)) {
    throw new UpstreamError(RPC_SERVICE, null, 'getParsedTokenAccountsByOwner returned no list');
  }

  for (const entry of accounts) {
    const info = parsedInfo(entry?.account?.data);
    // Defensive: the RPC filters by mint, but a wrong account must never inflate the balance.
    if (info === null || info.mint !== mint) {
      throw new UpstreamError(
        RPC_SERVICE,
        null,
        `getParsedTokenAccountsByOwner returned an unexpected token account for ${mint}`,
      );
    }
    if (pubkeyOf(entry) !== ata) continue;
    return info.state === 'frozen' ? 0n : BigInt(info.amount);
  }
  return 0n;
}

/**
 * SOL balance of `owner` in lamports (one `getBalance` call, `confirmed` commitment).
 *
 * @throws UpstreamError('solana-rpc') when the RPC call fails or returns something that is not a
 * non-negative integer.
 */
export async function getLamportBalance(
  connection: LamportBalanceReader,
  owner: string,
): Promise<bigint> {
  let lamports: unknown;
  try {
    lamports = await connection.getBalance(new PublicKey(owner), 'confirmed');
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new UpstreamError(RPC_SERVICE, null, `getBalance(${owner}) failed: ${detail}`, {
      cause: err,
    });
  }
  if (typeof lamports !== 'number' || !Number.isSafeInteger(lamports) || lamports < 0) {
    throw new UpstreamError(RPC_SERVICE, null, 'getBalance returned an unexpected value');
  }
  return BigInt(lamports);
}

function pubkeyOf(entry: unknown): string | null {
  if (!isObject(entry)) return null;
  const { pubkey } = entry;
  if (pubkey instanceof PublicKey) return pubkey.toBase58();
  return typeof pubkey === 'string' ? pubkey : null;
}

interface ParsedTokenAccountInfo {
  mint: string;
  amount: string;
  state: string | null;
}

/** Extracts `parsed.info` of a jsonParsed token account, or null when the shape is wrong. */
function parsedInfo(data: unknown): ParsedTokenAccountInfo | null {
  if (!isObject(data) || !isObject(data.parsed) || !isObject(data.parsed.info)) return null;
  const { info } = data.parsed;
  if (!isObject(info.tokenAmount)) return null;
  const { amount } = info.tokenAmount;
  if (typeof info.mint !== 'string' || typeof amount !== 'string' || !RAW_AMOUNT.test(amount)) {
    return null;
  }
  return {
    mint: info.mint,
    amount,
    state: typeof info.state === 'string' ? info.state : null,
  };
}
