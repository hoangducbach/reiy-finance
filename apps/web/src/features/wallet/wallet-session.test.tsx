// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BridgeSnapshot, PrivyBridgeProps, WalletSession } from './types';
import { SESSION_MARKER_KEY, useWalletSession, WalletSessionProvider } from './wallet-session';

const ADDRESS = 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh';

/** A stand-in for the lazily loaded Privy bridge, driven by the test. */
function makeBridge() {
  const props: { current: PrivyBridgeProps | null } = { current: null };
  const mounts = vi.fn();
  function FakeBridge(next: PrivyBridgeProps) {
    props.current = next;
    useEffect(() => mounts(), []);
    return null;
  }
  const report = (snapshot: Partial<BridgeSnapshot>) =>
    act(() =>
      props.current?.onSnapshot({
        ready: true,
        authenticated: false,
        address: null,
        logout: async () => {},
        signTransaction: async () => new Uint8Array(),
        ...snapshot,
      }),
    );
  return { FakeBridge, props, mounts, report };
}

let session: WalletSession;
function Probe() {
  session = useWalletSession();
  return <p>{`${session.status} ${session.address ?? '-'}`}</p>;
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe('WalletSessionProvider', () => {
  it('is unavailable without an app id and never mounts the bridge', async () => {
    const bridge = makeBridge();
    render(
      <WalletSessionProvider privyAppId=" " bridge={bridge.FakeBridge}>
        <Probe />
      </WalletSessionProvider>,
    );
    expect(screen.getByText('unavailable -')).toBeTruthy();
    await expect(session.login()).rejects.toThrow('not configured');
    expect(bridge.mounts).not.toHaveBeenCalled();
  });

  it('mounts the bridge only when a login is requested and resolves once signed in', async () => {
    const bridge = makeBridge();
    render(
      <WalletSessionProvider privyAppId="app" bridge={bridge.FakeBridge}>
        <Probe />
      </WalletSessionProvider>,
    );
    expect(screen.getByText('signed-out -')).toBeTruthy();
    expect(bridge.mounts).not.toHaveBeenCalled();

    let loggedIn = false;
    act(() => void session.login().then(() => (loggedIn = true)));
    await waitFor(() => expect(bridge.mounts).toHaveBeenCalledTimes(1));
    expect(bridge.props.current?.loginRequest).toBe(1);
    expect(screen.getByText('loading -')).toBeTruthy();

    bridge.report({ authenticated: true, address: ADDRESS });
    act(() => bridge.props.current?.onLoginResult(true));
    await waitFor(() => expect(loggedIn).toBe(true));
    expect(screen.getByText(`signed-in ${ADDRESS}`)).toBeTruthy();
    expect(window.localStorage.getItem(SESSION_MARKER_KEY)).toBe('1');
  });

  it('rejects the login when the user leaves it', async () => {
    const bridge = makeBridge();
    render(
      <WalletSessionProvider privyAppId="app" bridge={bridge.FakeBridge}>
        <Probe />
      </WalletSessionProvider>,
    );
    let promise!: Promise<void>;
    act(() => {
      promise = session.login();
    });
    await waitFor(() => expect(bridge.props.current).not.toBeNull());
    act(() => bridge.props.current?.onLoginResult(false));
    await expect(promise).rejects.toThrow('cancelled');
  });

  it('restores a returning session without a click and clears the marker on sign-out', async () => {
    window.localStorage.setItem(SESSION_MARKER_KEY, '1');
    const bridge = makeBridge();
    render(
      <WalletSessionProvider privyAppId="app" bridge={bridge.FakeBridge}>
        <Probe />
      </WalletSessionProvider>,
    );
    await waitFor(() => expect(bridge.mounts).toHaveBeenCalled());
    bridge.report({ authenticated: false });
    expect(window.localStorage.getItem(SESSION_MARKER_KEY)).toBeNull();
  });

  it('delegates signing to the bridge', async () => {
    const bridge = makeBridge();
    const signTransaction = vi.fn(async () => Uint8Array.of(7));
    render(
      <WalletSessionProvider privyAppId="app" bridge={bridge.FakeBridge}>
        <Probe />
      </WalletSessionProvider>,
    );
    await expect(session.signTransaction(Uint8Array.of(1), ADDRESS)).rejects.toMatchObject({
      name: 'WalletNotConnectedError',
    });

    act(() => void session.login().catch(() => {}));
    await waitFor(() => expect(bridge.props.current).not.toBeNull());
    bridge.report({ authenticated: true, address: ADDRESS, signTransaction });

    await expect(session.signTransaction(Uint8Array.of(1), ADDRESS)).resolves.toEqual(
      Uint8Array.of(7),
    );
    expect(signTransaction).toHaveBeenCalledWith(Uint8Array.of(1), ADDRESS);
  });

  it('survives a bridge that fails to load and lets the user try again', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    let fail = true;
    const bridge = makeBridge();
    function FlakyBridge(props: PrivyBridgeProps) {
      if (fail) throw new Error('chunk failed');
      return <bridge.FakeBridge {...props} />;
    }
    render(
      <WalletSessionProvider privyAppId="app" bridge={FlakyBridge}>
        <Probe />
      </WalletSessionProvider>,
    );

    let first!: Promise<void>;
    act(() => {
      first = session.login();
    });
    await expect(first).rejects.toThrow();
    expect(screen.getByText('signed-out -')).toBeTruthy();

    fail = false;
    act(() => void session.login().catch(() => {}));
    await waitFor(() => expect(bridge.mounts).toHaveBeenCalledTimes(1));
    error.mockRestore();
  });
});
