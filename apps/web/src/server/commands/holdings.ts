import { walletBalanceAmount } from '@reiy/coingecko';
import type { CoinGeckoClient } from '@reiy/coingecko';
import type { HoldingSnapshot } from '@reiy/core';
import { parseUsd } from './snapshot';

export type WalletCoinGecko = Pick<CoinGeckoClient, 'walletBalances' | 'walletPnl'>;

/** A token the wallet holds, with what is needed to price its PnL later. */
export interface WalletPosition {
  mint: string;
  /** Average buy price per displayed token from `/onchain/wallets/{address}/pnl`. */
  averageBuyUsd: number | null;
  /** Price per token CoinGecko reported with the balance; used while no live price is known. */
  balancePriceUsd: number | null;
}

/**
 * The wallet's non-zero Solana token balances with their average buy price. Both calls use the
 * client's wallet cache keys (balances 30 s, PnL 60 s), which `POST /api/swap/execute` deletes
 * after a trade, and always query `networks=solana`.
 */
export async function loadWalletPositions(
  coingecko: WalletCoinGecko,
  wallet: string,
): Promise<WalletPosition[]> {
  const [balances, pnl] = await Promise.all([
    coingecko.walletBalances(wallet),
    coingecko.walletPnl(wallet),
  ]);
  const averageBuy = new Map<string, number | null>();
  for (const stat of pnl.data.attributes.token_stats) {
    averageBuy.set(stat.address, parseUsd(stat.average_buy_price_usd));
  }
  const positions: WalletPosition[] = [];
  for (const item of balances.data.attributes.balances) {
    const amount = Number(walletBalanceAmount(item) ?? '0');
    if (!(amount > 0)) continue;
    positions.push({
      mint: item.address,
      averageBuyUsd: averageBuy.get(item.address) ?? null,
      balancePriceUsd: parseUsd(item.price_usd),
    });
  }
  return positions;
}

/**
 * Holdings of watchlist tokens. Unrealized PnL is `price / averageBuy - 1` with the live price
 * when known, so take-profit commands follow the market between wallet refreshes.
 */
export function toHoldings(
  positions: readonly WalletPosition[],
  assetIdOfMint: (mint: string) => string | null,
  livePriceUsd: (mint: string) => number | null,
): HoldingSnapshot[] {
  const holdings: HoldingSnapshot[] = [];
  for (const position of positions) {
    const assetId = assetIdOfMint(position.mint);
    if (assetId === null) continue;
    const price = livePriceUsd(position.mint) ?? position.balancePriceUsd;
    const cost = position.averageBuyUsd;
    const unrealizedPnlPct =
      price !== null && price > 0 && cost !== null && cost > 0 ? (price / cost - 1) * 100 : null;
    holdings.push({ mint: position.mint, assetId, unrealizedPnlPct });
  }
  return holdings;
}
