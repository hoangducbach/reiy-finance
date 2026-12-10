import { SOLANA_USDC_MINT } from '@reiy/core';
import type { WalletBalancesData, WalletPnlData } from './api';

export interface Holding {
  mint: string;
  symbol: string;
  name: string;
  /** Decimal string from CoinGecko, shown as is (never used for math). */
  balance: string | null;
  valueUsd: number | null;
  unrealizedPnlUsd: number | null;
}

export interface WalletSummary {
  totalUsd: number | null;
  unrealizedPnlUsd: number | null;
  realizedPnlUsd: number | null;
  /** Tokens other than USDC with a balance, largest value first. */
  holdings: Holding[];
  /** USDC ready to spend. */
  cashUsd: number | null;
}

/**
 * Display only. CoinGecko documents USD values as decimal strings, but a number must not crash the
 * deck, so both are accepted; anything else is unknown.
 */
export function usd(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || value.trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/** The balance as a display string, whether the upstream sent a string or a number. */
function balanceText(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
}

export function summarizeWallet(
  balances: WalletBalancesData | undefined,
  pnl: WalletPnlData | undefined,
): WalletSummary {
  const stats = new Map(
    (pnl?.attributes?.token_stats ?? []).map((stat) => [stat.address, stat] as const),
  );
  const items = balances?.attributes?.balances ?? [];
  const cash = items.find((item) => item.address === SOLANA_USDC_MINT);
  const holdings = items
    .filter((item) => item.address !== SOLANA_USDC_MINT)
    .filter((item) => Number(balanceText(item.balance)) > 0)
    .map<Holding>((item) => ({
      mint: item.address,
      symbol: item.symbol ?? '',
      name: item.name ?? item.symbol ?? '',
      balance: balanceText(item.balance),
      valueUsd: usd(item.value_usd),
      unrealizedPnlUsd: usd(stats.get(item.address)?.unrealized_pnl_usd),
    }))
    .sort((a, b) => (b.valueUsd ?? -1) - (a.valueUsd ?? -1));

  return {
    totalUsd: usd(balances?.attributes?.total_value_usd),
    unrealizedPnlUsd: usd(pnl?.attributes?.total_unrealized_pnl_usd),
    realizedPnlUsd: usd(pnl?.attributes?.total_realized_pnl_usd),
    holdings,
    cashUsd: usd(cash?.value_usd),
  };
}
