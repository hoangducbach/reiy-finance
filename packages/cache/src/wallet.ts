import { walletCacheKeys } from './keys.js';
import type { Cache } from './types.js';

/** Delete every cached entry for a wallet, e.g. after a swap executes (spec §4.2). */
export async function invalidateWallet(cache: Cache, address: string): Promise<void> {
  await cache.del(...walletCacheKeys(address));
}
