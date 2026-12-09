'use client';

import { PrivyProvider, useLogin, usePrivy, type PrivyClientConfig } from '@privy-io/react-auth';
import {
  toSolanaWalletConnectors,
  useSignTransaction,
  useWallets,
} from '@privy-io/react-auth/solana';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { WalletNotConnectedError, type PrivyBridgeProps } from './types';

/**
 * The only module that imports Privy. `WalletSessionProvider` loads it with a dynamic `import()`
 * on demand, so the Privy SDK (and its wallet connectors) is a separate chunk that is not part of
 * the first load of any page.
 *
 * It mounts `PrivyProvider` beside the app instead of around it: the app tree never remounts when
 * Privy arrives, and the app reads the session through `useWalletSession()` only.
 */

/** Privy setup from FRONTEND.md §9: dark, Solana only, embedded wallets for new users. */
export function createPrivyConfig(): PrivyClientConfig {
  return {
    appearance: { theme: 'dark', walletChainType: 'solana-only' },
    embeddedWallets: { solana: { createOnLogin: 'users-without-wallets' } },
    externalWallets: {
      solana: { connectors: toSolanaWalletConnectors(), chain: 'solana:mainnet' },
    },
  };
}

export default function PrivyBridge({ appId, ...props }: PrivyBridgeProps) {
  // Built once: a new config object on every render would make Privy re-initialize.
  const [config] = useState(createPrivyConfig);
  return (
    <PrivyProvider appId={appId} config={config}>
      <SessionReporter {...props} />
    </PrivyProvider>
  );
}

function SessionReporter({
  loginRequest,
  onSnapshot,
  onLoginResult,
}: Omit<PrivyBridgeProps, 'appId'>) {
  const { ready, authenticated, user, logout } = usePrivy();
  const { wallets } = useWallets();
  const { signTransaction } = useSignTransaction();

  const loginResult = useLatest(onLoginResult);
  const { login } = useLogin({
    onComplete: () => loginResult.current(true),
    onError: () => loginResult.current(false),
  });

  // A wallet connected in this browser first; else the Solana wallet linked to the account
  // (embedded wallets show up there before their provider is ready).
  const linked = user?.wallet?.chainType === 'solana' ? user.wallet.address : null;
  const address = authenticated ? (wallets[0]?.address ?? linked ?? null) : null;

  const walletsRef = useLatest(wallets);
  const signRef = useLatest(signTransaction);
  const logoutRef = useLatest(logout);
  // Stable identities: the snapshot only changes when the session does, whatever Privy returns.
  const stableLogout = useCallback(() => logoutRef.current(), [logoutRef]);

  const sign = useCallback(
    async (transaction: Uint8Array, owner: string): Promise<Uint8Array> => {
      const wallet = walletsRef.current.find((candidate) => candidate.address === owner);
      if (!wallet) throw new WalletNotConnectedError(owner);
      const { signedTransaction } = await signRef.current({
        transaction,
        wallet,
        chain: 'solana:mainnet',
        // The app's own confirmation is the review step. Privy's embedded-wallet screen would
        // open under the app's modal dialog, which traps focus and pointer events.
        options: { uiOptions: { showWalletUIs: false } },
      });
      return signedTransaction;
    },
    [walletsRef, signRef],
  );

  useEffect(() => {
    onSnapshot({ ready, authenticated, address, logout: stableLogout, signTransaction: sign });
  }, [ready, authenticated, address, stableLogout, sign, onSnapshot]);

  const loginRef = useLatest(login);
  const handledRequest = useRef(0);
  useEffect(() => {
    if (!ready || loginRequest <= handledRequest.current) return;
    handledRequest.current = loginRequest;
    if (authenticated) loginResult.current(true);
    else loginRef.current();
  }, [ready, authenticated, loginRequest, loginRef, loginResult]);

  return null;
}

/** A ref that always holds the latest value, for callbacks that must not change identity. */
function useLatest<T>(value: T) {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}
