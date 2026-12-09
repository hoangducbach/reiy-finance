/**
 * Query keys for a wallet's BFF data (`/api/rwa/wallets/{address}/balances` and `/pnl`). Every
 * key starts with `['wallet', address]`, so one `invalidateQueries({ queryKey:
 * walletKeys.all(address) })` after a trade refreshes all of them (FRONTEND.md §6).
 */
export const walletKeys = {
  all: (address: string) => ['wallet', address] as const,
  balances: (address: string) => ['wallet', address, 'balances'] as const,
  pnl: (address: string) => ['wallet', address, 'pnl'] as const,
};
