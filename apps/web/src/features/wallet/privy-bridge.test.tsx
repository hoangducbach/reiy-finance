// @vitest-environment jsdom
import { act, cleanup, render, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BridgeSnapshot } from './types';

const OWNER = 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh';
const OTHER = 'GCkWCknJ46pyPNHC9DPjTxedvjLHYJUVioxe7X5o6xa4';

const privy = vi.hoisted(() => ({
  ready: true,
  authenticated: true,
  user: null as unknown,
  login: vi.fn(),
  loginCallbacks: null as null | { onComplete?: () => void; onError?: () => void },
  wallets: [] as { address: string }[],
  signTransaction: vi.fn(),
  signAndSendTransaction: vi.fn(),
}));

vi.mock('@privy-io/react-auth', () => ({
  PrivyProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  usePrivy: () => ({
    ready: privy.ready,
    authenticated: privy.authenticated,
    user: privy.user,
    logout: async () => {},
  }),
  useLogin: (callbacks: typeof privy.loginCallbacks) => {
    privy.loginCallbacks = callbacks;
    return { login: privy.login };
  },
}));

vi.mock('@privy-io/react-auth/solana', () => ({
  toSolanaWalletConnectors: () => ({}),
  useWallets: () => ({ ready: true, wallets: privy.wallets }),
  useSignTransaction: () => ({ signTransaction: privy.signTransaction }),
  // Present so a regression to sign-and-send would be caught by the assertions below.
  useSignAndSendTransaction: () => ({ signAndSendTransaction: privy.signAndSendTransaction }),
}));

const { default: PrivyBridge } = await import('./privy-bridge');

function renderBridge(loginRequest = 0) {
  const snapshots: BridgeSnapshot[] = [];
  const onLoginResult = vi.fn();
  const view = render(
    <PrivyBridge
      appId="app"
      loginRequest={loginRequest}
      onSnapshot={(snapshot) => snapshots.push(snapshot)}
      onLoginResult={onLoginResult}
    />,
  );
  return { snapshots, onLoginResult, view, latest: () => snapshots.at(-1)! };
}

beforeEach(() => {
  privy.ready = true;
  privy.authenticated = true;
  privy.user = null;
  privy.wallets = [{ address: OTHER }, { address: OWNER }];
  privy.login.mockReset();
  privy.signTransaction.mockReset();
  privy.signAndSendTransaction.mockReset();
});

afterEach(() => cleanup());

describe('PrivyBridge', () => {
  it('reports the session with the first connected wallet', () => {
    const { latest } = renderBridge();
    expect(latest()).toMatchObject({ ready: true, authenticated: true, address: OTHER });
  });

  it('signs with the wallet that owns the order, sign only, and returns the signed bytes', async () => {
    const signed = Uint8Array.of(9, 9, 9);
    privy.signTransaction.mockResolvedValue({ signedTransaction: signed });
    const { latest } = renderBridge();
    const unsigned = Uint8Array.of(1, 2, 3);

    await expect(latest().signTransaction(unsigned, OWNER)).resolves.toBe(signed);

    expect(privy.signTransaction).toHaveBeenCalledTimes(1);
    const input = privy.signTransaction.mock.calls[0]?.[0];
    expect(input.transaction).toBe(unsigned);
    expect(input.wallet).toBe(privy.wallets[1]);
    expect(input.chain).toBe('solana:mainnet');
    expect(input.options).toEqual({ uiOptions: { showWalletUIs: false } });
    expect(privy.signAndSendTransaction).not.toHaveBeenCalled();
  });

  it('refuses to sign when the order wallet is not connected', async () => {
    privy.wallets = [{ address: OTHER }];
    const { latest } = renderBridge();
    await expect(latest().signTransaction(Uint8Array.of(1), OWNER)).rejects.toMatchObject({
      name: 'WalletNotConnectedError',
    });
    expect(privy.signTransaction).not.toHaveBeenCalled();
  });

  it('opens the login once per request and reports how it ended', async () => {
    privy.authenticated = false;
    const { view, onLoginResult } = renderBridge(1);
    await waitFor(() => expect(privy.login).toHaveBeenCalledTimes(1));

    // A re-render with the same request does not open it again.
    view.rerender(
      <PrivyBridge
        appId="app"
        loginRequest={1}
        onSnapshot={() => {}}
        onLoginResult={onLoginResult}
      />,
    );
    expect(privy.login).toHaveBeenCalledTimes(1);

    act(() => privy.loginCallbacks?.onError?.());
    expect(onLoginResult).toHaveBeenLastCalledWith(false);
    act(() => privy.loginCallbacks?.onComplete?.());
    expect(onLoginResult).toHaveBeenLastCalledWith(true);
  });

  it('answers a login request at once when already signed in', async () => {
    const { onLoginResult } = renderBridge(1);
    await waitFor(() => expect(onLoginResult).toHaveBeenCalledWith(true));
    expect(privy.login).not.toHaveBeenCalled();
  });
});
