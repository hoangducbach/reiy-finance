'use client';

import { QueryClientProvider } from '@tanstack/react-query';
import dynamic from 'next/dynamic';
import { useEffect, useState, type ReactNode } from 'react';
import { WalletSessionProvider } from '@/features/wallet/wallet-session';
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

  // Privy is not imported here: `WalletSessionProvider` loads it on demand (FRONTEND.md §9).
  return (
    <QueryClientProvider client={queryClient}>
      <WalletAvailableContext.Provider value={walletAvailable}>
        <WalletSessionProvider privyAppId={appId}>{children}</WalletSessionProvider>
      </WalletAvailableContext.Provider>
      <ReactQueryDevtools />
    </QueryClientProvider>
  );
}
