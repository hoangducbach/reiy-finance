/**
 * Wallet types shared by the session provider and the lazily loaded Privy bridge. This module
 * must not import Privy: it is part of the first page load.
 */

/**
 * - `unavailable`: no Privy app id, so no wallet features.
 * - `loading`: Privy is loading or starting.
 * - `signed-out` / `signed-in`: `address` is the user's Solana wallet when signed in. Before
 *   Privy is loaded (it loads on demand), a visitor with no saved session reads as `signed-out`.
 */
export type WalletSessionStatus = 'unavailable' | 'loading' | 'signed-out' | 'signed-in';

export interface WalletSession {
  status: WalletSessionStatus;
  /** Base58 Solana address of the connected wallet, or null. */
  address: string | null;
  /**
   * Loads Privy if needed and opens its login. Resolves once signed in; rejects when the user
   * leaves the login or wallets are not configured.
   */
  login: () => Promise<void>;
  logout: () => Promise<void>;
  /**
   * Signs a serialized transaction with the connected wallet `owner` and returns the signed
   * bytes. Sign only: it never sends the transaction (FRONTEND.md §9).
   *
   * @throws WalletNotConnectedError when `owner` is not a connected wallet.
   */
  signTransaction: (transaction: Uint8Array, owner: string) => Promise<Uint8Array>;
  /** Starts downloading the wallet code ahead of a likely click (hover, focus). */
  preload: () => void;
}

/** What the Privy bridge reports up to the session provider. */
export interface BridgeSnapshot {
  ready: boolean;
  authenticated: boolean;
  address: string | null;
  logout: () => Promise<void>;
  signTransaction: WalletSession['signTransaction'];
}

export interface PrivyBridgeProps {
  appId: string;
  /** Incremented for every login request; the bridge opens the login once per increment. */
  loginRequest: number;
  onSnapshot: (snapshot: BridgeSnapshot) => void;
  /** `true`: signed in (or already was). `false`: the user left the login. */
  onLoginResult: (ok: boolean) => void;
}

export class WalletNotConnectedError extends Error {
  override readonly name = 'WalletNotConnectedError';

  constructor(readonly owner: string | null) {
    super('The wallet for this order is not connected');
  }
}
