// @vitest-environment jsdom
import { useQueryClient } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useWalletAvailable } from '@/hooks/use-wallet-available';

const privyProvider = vi.hoisted(() => vi.fn());

vi.mock('@privy-io/react-auth', () => ({
  PrivyProvider: (props: { appId: string; config?: unknown; children: ReactNode }) => {
    privyProvider(props);
    return <div data-testid="privy">{props.children}</div>;
  },
}));

vi.mock('@privy-io/react-auth/solana', () => ({
  toSolanaWalletConnectors: () => ({ kind: 'solana-connectors' }),
}));

// Imported after the mocks so it picks up the fake Privy modules.
const { Providers } = await import('./providers');

function Probe() {
  const walletAvailable = useWalletAvailable();
  const queryClient = useQueryClient();
  return (
    <p>
      wallet {walletAvailable ? 'on' : 'off'}, staleTime{' '}
      {String(queryClient.getDefaultOptions().queries?.staleTime)}
    </p>
  );
}

afterEach(() => {
  cleanup();
  privyProvider.mockClear();
  vi.unstubAllEnvs();
});

describe('Providers', () => {
  it('wraps children in Privy when the app id is set', () => {
    render(
      <Providers privyAppId="app-123">
        <Probe />
      </Providers>,
    );

    expect(screen.getByText('wallet on, staleTime 30000')).toBeTruthy();
    expect(screen.getByTestId('privy')).toBeTruthy();
    expect(privyProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        appId: 'app-123',
        config: {
          appearance: { theme: 'dark', walletChainType: 'solana-only' },
          embeddedWallets: { solana: { createOnLogin: 'users-without-wallets' } },
          externalWallets: {
            solana: { connectors: { kind: 'solana-connectors' }, chain: 'solana:mainnet' },
          },
        },
      }),
    );
  });

  it('renders children without Privy when the app id is missing or blank', () => {
    const { unmount } = render(
      <Providers privyAppId="">
        <Probe />
      </Providers>,
    );
    expect(screen.getByText('wallet off, staleTime 30000')).toBeTruthy();
    expect(screen.queryByTestId('privy')).toBeNull();
    unmount();

    render(
      <Providers privyAppId="   ">
        <Probe />
      </Providers>,
    );
    expect(screen.queryByTestId('privy')).toBeNull();
    expect(privyProvider).not.toHaveBeenCalled();
  });

  it('warns once in development when the app id is missing', () => {
    vi.stubEnv('NODE_ENV', 'development');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const { unmount } = render(<Providers privyAppId="">child</Providers>);
    unmount();
    render(<Providers privyAppId="">child</Providers>);

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain('NEXT_PUBLIC_PRIVY_APP_ID');
  });

  it('reads the app id from NEXT_PUBLIC_PRIVY_APP_ID by default', () => {
    vi.stubEnv('NEXT_PUBLIC_PRIVY_APP_ID', 'env-app');

    render(<Providers>child</Providers>);

    expect(privyProvider).toHaveBeenCalledWith(expect.objectContaining({ appId: 'env-app' }));
  });
});
