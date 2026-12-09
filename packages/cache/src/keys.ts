/**
 * Cache keys shared across packages. Wallet keys live here because the swap
 * flow must delete them after a successful execute (spec §4.2).
 */
export const cacheKeys = {
  walletBalances: (address: string) => `cg:wallet:balances:solana:${address}`,
  walletPnl: (address: string) => `cg:wallet:pnl:solana:${address}`,
} as const;

export function walletCacheKeys(address: string): string[] {
  return [cacheKeys.walletBalances(address), cacheKeys.walletPnl(address)];
}
