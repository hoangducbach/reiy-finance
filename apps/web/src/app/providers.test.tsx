// @vitest-environment jsdom
import { useQueryClient } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useWalletSession } from '@/features/wallet/wallet-session';
import { useWalletAvailable } from '@/hooks/use-wallet-available';

const privyProvider = vi.hoisted(() => vi.fn());

vi.mock('@privy-io/react-auth', () => ({
  PrivyProvider: (props: { appId: string; config?: unknown; children: ReactNode }) => {
    privyProvider(props);
    return <div data-testid="privy">{props.children}</div>;
  },
  usePrivy: () => ({ ready: false, authenticated: false, user: null, logout: async () => {} }),
  useLogin: () => ({ login: () => {} }),
}));

vi.mock('@privy-io/react-auth/solana', () => ({
  toSolanaWalletConnectors: () => ({ kind: 'solana-connectors' }),
  useWallets: () => ({ ready: true, wallets: [] }),
  useSignTransaction: () => ({ signTransaction: vi.fn() }),
}));

// Imported after the mocks so it picks up the fake Privy modules.
const { Providers } = await import('./providers');

let session: ReturnType<typeof useWalletSession> | null = null;

function Probe() {
  const walletAvailable = useWalletAvailable();
  const queryClient = useQueryClient();
  session = useWalletSession();
  return (
    <p>
      wallet {walletAvailable ? 'on' : 'off'}, session {session.status}, staleTime{' '}
      {String(queryClient.getDefaultOptions().queries?.staleTime)}
    </p>
  );
}

afterEach(() => {
  cleanup();
  privyProvider.mockClear();
  session = null;
  window.localStorage.clear();
  vi.unstubAllEnvs();
});

describe('Providers', () => {
  it('does not load Privy until a sign-in asks for it', async () => {
    render(
      <Providers privyAppId="app-123">
        <Probe />
      </Providers>,
    );

    expect(screen.getByText('wallet on, session signed-out, staleTime 30000')).toBeTruthy();
    expect(screen.queryByTestId('privy')).toBeNull();
    expect(privyProvider).not.toHaveBeenCalled();

    act(() => void session?.login().catch(() => {}));

    await waitFor(() => expect(screen.getByTestId('privy')).toBeTruthy());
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
    // Privy mounts beside the app, not around it: the app tree is not remounted.
    expect(screen.getByTestId('privy').textContent).toBe('');
    expect(screen.getByText(/session loading/)).toBeTruthy();
  });

  it('loads Privy right away for a returning user', async () => {
    window.localStorage.setItem('reiy:wallet-session', '1');
    render(
      <Providers privyAppId="app-123">
        <Probe />
      </Providers>,
    );
    await waitFor(() => expect(screen.getByTestId('privy')).toBeTruthy());
  });

  it('renders children without wallets when the app id is missing or blank', () => {
    const { unmount } = render(
      <Providers privyAppId="">
        <Probe />
      </Providers>,
    );
    expect(screen.getByText('wallet off, session unavailable, staleTime 30000')).toBeTruthy();
    unmount();

    render(
      <Providers privyAppId="   ">
        <Probe />
      </Providers>,
    );
    expect(screen.getByText(/wallet off/)).toBeTruthy();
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

  it('reads the app id from NEXT_PUBLIC_PRIVY_APP_ID by default', async () => {
    vi.stubEnv('NEXT_PUBLIC_PRIVY_APP_ID', 'env-app');

    render(
      <Providers>
        <Probe />
      </Providers>,
    );
    act(() => void session?.login().catch(() => {}));

    await waitFor(() =>
      expect(privyProvider).toHaveBeenCalledWith(expect.objectContaining({ appId: 'env-app' })),
    );
  });
});
