'use client';

import {
  Component,
  createContext,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react';
import {
  WalletNotConnectedError,
  type BridgeSnapshot,
  type PrivyBridgeProps,
  type WalletSession,
} from './types';

export type { WalletSession, WalletSessionStatus } from './types';
export { WalletNotConnectedError } from './types';

/**
 * Privy is loaded on demand. This `import()` is the only path to `@privy-io/*`, so webpack puts
 * the SDK in its own chunk and the first load of "/" does not download it. It is fetched when the
 * user starts a sign-in or a trade (or hovers the wallet button), or right after hydration for a
 * returning user whose session marker is set.
 */
const loadPrivyBridge = () => import('./privy-bridge');
const LazyPrivyBridge = lazy(loadPrivyBridge);

/** Set while a Privy session exists, so a returning user's session is restored without a click. */
export const SESSION_MARKER_KEY = 'reiy:wallet-session';

const noopAsync = async () => {};

export const UNAVAILABLE_WALLET_SESSION: WalletSession = {
  status: 'unavailable',
  address: null,
  login: () => Promise.reject(new Error('Wallet sign-in is not configured')),
  logout: noopAsync,
  signTransaction: () => Promise.reject(new WalletNotConnectedError(null)),
  preload: () => {},
};

/** Exported for tests, which provide a session without Privy. */
export const WalletSessionContext = createContext<WalletSession>(UNAVAILABLE_WALLET_SESSION);

export function useWalletSession(): WalletSession {
  return useContext(WalletSessionContext);
}

export interface WalletSessionProviderProps {
  children: ReactNode;
  /** `NEXT_PUBLIC_PRIVY_APP_ID`; without it the session is `unavailable`. */
  privyAppId: string | null | undefined;
  /** Test seam: replaces the lazily loaded Privy bridge. */
  bridge?: ComponentType<PrivyBridgeProps>;
}

interface PendingLogin {
  resolve: () => void;
  reject: (error: Error) => void;
}

/**
 * One place that knows about wallets. Components read `useWalletSession()` and never touch
 * Privy, so they also render when `NEXT_PUBLIC_PRIVY_APP_ID` is not set or before Privy loads.
 */
export function WalletSessionProvider({
  children,
  privyAppId,
  bridge: Bridge = LazyPrivyBridge,
}: WalletSessionProviderProps) {
  const appId = privyAppId?.trim() || null;
  const [mounted, setMounted] = useState(false);
  const [snapshot, setSnapshot] = useState<BridgeSnapshot | null>(null);
  const [loginRequest, setLoginRequest] = useState(0);
  const pending = useRef<PendingLogin[]>([]);

  // Read after hydration: the server cannot see localStorage, and the markup must match.
  useEffect(() => {
    if (appId && readMarker()) setMounted(true);
  }, [appId]);

  const settleLogins = useCallback((ok: boolean) => {
    const waiting = pending.current;
    pending.current = [];
    for (const login of waiting) {
      if (ok) login.resolve();
      else login.reject(new Error('Sign-in was cancelled'));
    }
  }, []);

  const login = useCallback(() => {
    if (!appId) return Promise.reject(new Error('Wallet sign-in is not configured'));
    return new Promise<void>((resolve, reject) => {
      pending.current.push({ resolve, reject });
      setMounted(true);
      setLoginRequest((count) => count + 1);
    });
  }, [appId]);

  const onSnapshot = useCallback((next: BridgeSnapshot) => {
    setSnapshot(next);
    if (next.ready) writeMarker(next.authenticated);
  }, []);

  const onLoadError = useCallback(() => {
    // The chunk or Privy failed to start: forget it so the next click can try again.
    setMounted(false);
    setSnapshot(null);
    settleLogins(false);
  }, [settleLogins]);

  const session = useMemo<WalletSession>(() => {
    if (!appId) return UNAVAILABLE_WALLET_SESSION;
    const status = !mounted
      ? 'signed-out'
      : !snapshot?.ready
        ? 'loading'
        : snapshot.authenticated
          ? 'signed-in'
          : 'signed-out';
    return {
      status,
      address: status === 'signed-in' ? (snapshot?.address ?? null) : null,
      login,
      logout: snapshot?.logout ?? noopAsync,
      signTransaction: snapshot
        ? snapshot.signTransaction
        : () => Promise.reject(new WalletNotConnectedError(null)),
      preload: () => void loadPrivyBridge().catch(() => {}),
    };
  }, [appId, mounted, snapshot, login]);

  return (
    <WalletSessionContext.Provider value={session}>
      {children}
      {appId && mounted ? (
        <BridgeBoundary onError={onLoadError}>
          <Suspense fallback={null}>
            <Bridge
              appId={appId}
              loginRequest={loginRequest}
              onSnapshot={onSnapshot}
              onLoginResult={settleLogins}
            />
          </Suspense>
        </BridgeBoundary>
      ) : null}
    </WalletSessionContext.Provider>
  );
}

/** Keeps a failed Privy load from taking the page down with it. */
class BridgeBoundary extends Component<
  { children: ReactNode; onError: (error: unknown) => void },
  { failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: unknown) {
    console.error('[wallet] Privy failed to load', error);
    this.props.onError(error);
  }

  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

function readMarker(): boolean {
  try {
    return window.localStorage.getItem(SESSION_MARKER_KEY) === '1';
  } catch {
    return false;
  }
}

function writeMarker(signedIn: boolean): void {
  try {
    if (signedIn) window.localStorage.setItem(SESSION_MARKER_KEY, '1');
    else window.localStorage.removeItem(SESSION_MARKER_KEY);
  } catch {
    // Storage can be off (private mode): the session then needs a click to come back.
  }
}
