import { describe, expect, it, vi } from 'vitest';
import { cacheKeys, walletCacheKeys } from './keys.js';
import { createMemoryCache } from './memory.js';
import { invalidateWallet } from './wallet.js';

const WALLET = 'Wallet1111111111111111111111111111111111111';
const OTHER_WALLET = 'Other11111111111111111111111111111111111111';

describe('invalidateWallet', () => {
  it('deletes the balance and PnL entries of the wallet only', async () => {
    const cache = createMemoryCache();
    await cache.set(cacheKeys.walletBalances(WALLET), { sol: 1 }, 60);
    await cache.set(cacheKeys.walletPnl(WALLET), { pnl: 2 }, 60);
    await cache.set(cacheKeys.walletBalances(OTHER_WALLET), { sol: 3 }, 60);

    await invalidateWallet(cache, WALLET);

    expect(await cache.get(cacheKeys.walletBalances(WALLET))).toBeNull();
    expect(await cache.get(cacheKeys.walletPnl(WALLET))).toBeNull();
    expect(await cache.get(cacheKeys.walletBalances(OTHER_WALLET))).toEqual({ sol: 3 });
  });

  it('deletes all wallet keys in a single del call', async () => {
    const cache = createMemoryCache();
    const del = vi.spyOn(cache, 'del');

    await invalidateWallet(cache, WALLET);

    expect(del).toHaveBeenCalledTimes(1);
    expect(del).toHaveBeenCalledWith(...walletCacheKeys(WALLET));
  });
});
