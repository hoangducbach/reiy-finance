'use client';

import { createContext, useContext } from 'react';

/** True when `NEXT_PUBLIC_PRIVY_APP_ID` is set and `PrivyProvider` is mounted. */
export const WalletAvailableContext = createContext(false);

/**
 * Whether wallet features can run. When false there is no `PrivyProvider` in the tree, so Privy
 * hooks must not be called: show a "wallet not configured" state instead.
 */
export function useWalletAvailable(): boolean {
  return useContext(WalletAvailableContext);
}
