import type { RwaDetail, RwaToken, SolanaRwaToken, WalletBalanceItem } from './types.js';

/**
 * Key of the Solana entry in an RWA token's `platforms` object. CoinGecko uses
 * `solana` as the asset platform id elsewhere; confirm against a live
 * `/rwas/{id}?tokens=true` response.
 */
export const SOLANA_PLATFORM_KEY = 'solana';

/** GeckoTerminal network id for Solana (onchain and wallet endpoints). */
export const SOLANA_NETWORK = 'solana';

/** Invalid caller input, rejected before any request is sent. */
export class CoinGeckoInputError extends Error {
  override readonly name = 'CoinGeckoInputError';
}

const BASE58_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** True when `value` looks like a base58 Solana address (32 to 44 chars). */
export function isSolanaAddress(value: unknown): value is string {
  return typeof value === 'string' && BASE58_ADDRESS.test(value);
}

export function assertSolanaAddress(value: unknown, label = 'address'): string {
  if (!isSolanaAddress(value)) {
    throw new CoinGeckoInputError(`Invalid Solana ${label}: expected a base58 string`);
  }
  return value;
}

/** RWA ids are slugs such as `nvidia` or `spdr-s-p-500-etf`. */
export function assertId(value: unknown, label = 'id'): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new CoinGeckoInputError(`Invalid ${label}: expected a non-empty string`);
  }
  return value.trim();
}

/** Solana mint of an RWA token, or `null` when it has no Solana deployment. */
export function solanaMintOf(token: RwaToken): string | null {
  const entry = token.platforms?.[SOLANA_PLATFORM_KEY];
  let address: unknown = entry;
  if (entry !== null && typeof entry === 'object') address = entry.contract_address;
  if (typeof address !== 'string') return null;
  const trimmed = address.trim();
  return isSolanaAddress(trimmed) ? trimmed : null;
}

/**
 * Tokens of an RWA that are deployed on Solana (spec §3.1 BFF filter). The
 * spec filters by `network === "solana"`; the real response keys deployments
 * by platform id in `platforms`, so this reads `platforms.solana`.
 */
export function getSolanaTokens(detail: Pick<RwaDetail, 'tokens'>): SolanaRwaToken[] {
  const result: SolanaRwaToken[] = [];
  for (const token of detail.tokens ?? []) {
    const solanaMint = solanaMintOf(token);
    if (solanaMint !== null) result.push({ ...token, solanaMint });
  }
  return result;
}

/**
 * Exact decimal string for `raw / 10^decimals`, using bigint math so large
 * raw amounts never lose precision. Trailing fractional zeros are removed.
 */
export function formatUnits(raw: string | bigint, decimals: number): string {
  if (!Number.isInteger(decimals) || decimals < 0) {
    throw new CoinGeckoInputError('decimals must be a non-negative integer');
  }
  const value = typeof raw === 'bigint' ? raw : BigInt(raw);
  const negative = value < 0n;
  const digits = (negative ? -value : value).toString();
  if (decimals === 0) return (negative ? '-' : '') + digits;
  const padded = digits.padStart(decimals + 1, '0');
  const whole = padded.slice(0, -decimals);
  const fraction = padded.slice(-decimals).replace(/0+$/, '');
  return (negative ? '-' : '') + (fraction ? `${whole}.${fraction}` : whole);
}

/**
 * Token amount of a wallet balance item as an exact decimal string.
 *
 * Uses `balance` when present. When it is `null` (new tokens, spec §3.2),
 * falls back to `balance_raw / 10^decimals` computed with bigint math.
 * Returns `null` when neither is usable. Convert with `Number()` only for
 * display, as large values can lose precision.
 */
export function walletBalanceAmount(
  item: Pick<WalletBalanceItem, 'balance' | 'balance_raw' | 'decimals'>,
): string | null {
  if (item.balance !== null && item.balance !== undefined) {
    const balance = String(item.balance).trim();
    if (balance !== '') return balance;
  }
  const raw =
    item.balance_raw === null || item.balance_raw === undefined
      ? ''
      : String(item.balance_raw).trim();
  const { decimals } = item;
  if (
    !/^\d+$/.test(raw) ||
    typeof decimals !== 'number' ||
    !Number.isInteger(decimals) ||
    decimals < 0
  ) {
    return null;
  }
  return formatUnits(raw, decimals);
}
