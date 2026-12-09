import { z } from 'zod';
import type { ServerDeps } from '@/server/deps';
import { NO_STORE, onchainResponse, solanaAddressParam } from './shared';

export type WalletPathParams = { address: string };

const walletPathSchema = z.object({ address: solanaAddressParam });

// Wallet data is per user and the swap flow invalidates it in Redis after a trade, so a CDN
// copy could show a stale balance: never store it outside the BFF cache. The client always
// queries `networks=solana`; handlers have no way to pass another network.

/** `GET /api/rwa/wallets/{address}/balances` → `/onchain/wallets/{address}/balances`. */
export async function handleWalletBalances(
  _request: Request,
  params: WalletPathParams,
  deps: Pick<ServerDeps, 'coingecko'>,
): Promise<Response> {
  const { address } = walletPathSchema.parse(params);
  const balances = await deps.coingecko.walletBalances(address);
  return onchainResponse(balances.data, NO_STORE);
}

/** `GET /api/rwa/wallets/{address}/pnl` → `/onchain/wallets/{address}/pnl`. */
export async function handleWalletPnl(
  _request: Request,
  params: WalletPathParams,
  deps: Pick<ServerDeps, 'coingecko'>,
): Promise<Response> {
  const { address } = walletPathSchema.parse(params);
  const pnl = await deps.coingecko.walletPnl(address);
  return onchainResponse(pnl.data, NO_STORE);
}
