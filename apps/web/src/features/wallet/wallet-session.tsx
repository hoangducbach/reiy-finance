'use client';

import { usePrivy } from '@privy-io/react-auth';
import { useWallets } from '@privy-io/react-auth/solana';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useWalletAvailable } from '@/hooks/use-wallet-available';

/**
 * - `unavailable`: no Privy app id, so no wallet features (Privy hooks must not run).
 * - `loading`: Privy is starting.
 * - `signed-out` / `signed-in`: `address` is the user's Solana wallet when signed in.
 */
export type WalletSessionStatus = 'unavailable' | 'loading' | 'signed-out' | 'signed-in';

export interface WalletSession {
  status: WalletSessionStatus;
  /** Base58 Solana address of the connected wallet, or null. */
  address: string | null;
  login: () => void;
  logout: () => Promise<void>;
}

const noop = () => {};

export const UNAVAILABLE_WALLET_SESSION: WalletSession = {
  status: 'unavailable',
  address: null,
  login: noop,
  logout: async () => {},
};

/** Exported for tests, which provide a session without Privy. */
export const WalletSessionContext = createContext<WalletSession>(UNAVAILABLE_WALLET_SESSION);

export function useWalletSession(): WalletSession {
  return useContext(WalletSessionContext);
}

/**
 * One place that knows about Privy. Components read `useWalletSession()` and never call Privy
 * hooks themselves, so they also render when `NEXT_PUBLIC_PRIVY_APP_ID` is not set.
 */
export function WalletSessionProvider({ children }: { children: ReactNode }) {
  const available = useWalletAvailable();
  if (!available) {
    return (
      <WalletSessionContext.Provider value={UNAVAILABLE_WALLET_SESSION}>
        {children}
      </WalletSessionContext.Provider>
    );
  }
  return <PrivyWalletSession>{children}</PrivyWalletSession>;
}

function PrivyWalletSession({ children }: { children: ReactNode }) {
  const { ready, authenticated, user, login, logout } = usePrivy();
  const { wallets } = useWallets();

  // A wallet connected in this browser first; else the Solana wallet linked to the account
  // (embedded wallets show up there before their provider is ready).
  const linked = user?.wallet?.chainType === 'solana' ? user.wallet.address : null;
  const address = authenticated ? (wallets[0]?.address ?? linked) : null;
  const status: WalletSessionStatus = !ready
    ? 'loading'
    : authenticated
      ? 'signed-in'
      : 'signed-out';

  const session = useMemo<WalletSession>(
    () => ({ status, address, login: () => login(), logout }),
    [status, address, login, logout],
  );

  return <WalletSessionContext.Provider value={session}>{children}</WalletSessionContext.Provider>;
}
