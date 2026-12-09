'use client';

import { PrivyProvider, type PrivyClientConfig } from '@privy-io/react-auth';
import { toSolanaWalletConnectors } from '@privy-io/react-auth/solana';
import { QueryClientProvider } from '@tanstack/react-query';
import dynamic from 'next/dynamic';
import { useEffect, useState, type ReactNode } from 'react';
import { WalletAvailableContext } from '@/hooks/use-wallet-available';
import { createQueryClient } from '@/lib/query-client';

// Devtools stay out of production bundles: the import only exists in development builds.
const ReactQueryDevtools =
  process.env.NODE_ENV === 'development'
    ? dynamic(
        () => import('@tanstack/react-query-devtools').then((mod) => mod.ReactQueryDevtools),
        { ssr: false },
      )
    : () => null;

/** Privy setup from FRONTEND.md §9: dark, Solana only, embedded wallets for new users. */
function createPrivyConfig(): PrivyClientConfig {
  return {
    appearance: { theme: 'dark', walletChainType: 'solana-only' },
    embeddedWallets: { solana: { createOnLogin: 'users-without-wallets' } },
    externalWallets: {
      solana: { connectors: toSolanaWalletConnectors(), chain: 'solana:mainnet' },
    },
  };
}

let warnedMissingPrivy = false;

export interface ProvidersProps {
  children: ReactNode;
  /** Defaults to `NEXT_PUBLIC_PRIVY_APP_ID`. Public by design: it is not a secret. */
  privyAppId?: string;
}

export function Providers({
  children,
  privyAppId = process.env.NEXT_PUBLIC_PRIVY_APP_ID,
}: ProvidersProps) {
  const [queryClient] = useState(createQueryClient);
  const appId = privyAppId?.trim() ?? '';
  const walletAvailable = appId !== '';

  useEffect(() => {
    if (walletAvailable || warnedMissingPrivy || process.env.NODE_ENV !== 'development') return;
    warnedMissingPrivy = true;
    console.warn(
      'NEXT_PUBLIC_PRIVY_APP_ID is not set: wallet login is disabled. Add it to .env.local.',
    );
  }, [walletAvailable]);

  const content = (
    <QueryClientProvider client={queryClient}>
      <WalletAvailableContext.Provider value={walletAvailable}>
        {children}
      </WalletAvailableContext.Provider>
      <ReactQueryDevtools />
    </QueryClientProvider>
  );

  return walletAvailable ? <PrivyWallets appId={appId}>{content}</PrivyWallets> : content;
}

function PrivyWallets({ appId, children }: { appId: string; children: ReactNode }) {
  // Built once: a new config object on every render would make Privy re-initialize.
  const [config] = useState(createPrivyConfig);
  return (
    <PrivyProvider appId={appId} config={config}>
      {children}
    </PrivyProvider>
  );
}
