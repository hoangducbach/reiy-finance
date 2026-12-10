import { UpstreamError } from '@reiy/core';
import type { TokenSafetyReport } from '@reiy/core';
import {
  MULTIPLIER_GUARD_WINDOW_SEC,
  decodeMintAccount,
  evaluateMintSafety,
  inspectRwaMintSafety,
  parseMintAddress,
} from '@reiy/solana';
import type { DecodedMintState, MintAccountReader } from '@reiy/solana';
import type { AccountInfo, PublicKey } from '@solana/web3.js';
import { createLimiter } from '@/server/limit';

/** The Connection methods the hub uses; a web3.js `Connection` satisfies it. */
export interface SafetyConnection extends MintAccountReader {
  onAccountChange(
    publicKey: PublicKey,
    callback: (accountInfo: AccountInfo<Buffer>) => void,
    config: { commitment: 'confirmed'; encoding: 'base64' },
  ): number;
  removeAccountChangeListener(id: number): Promise<void>;
}

export type SafetyListener = (report: TokenSafetyReport) => void;

export interface SafetySubscription {
  snapshot: TokenSafetyReport;
  /** Idempotent. */
  unsubscribe(): void;
}

export interface SafetyHub {
  /**
   * Resolves once the mint has been read. Rejects like `inspectRwaMintSafety`
   * (InvalidMintAddressError, MintAccountNotFoundError, UpstreamError) so callers can answer
   * with a JSON error before they start streaming.
   */
  subscribe(mint: string, listener: SafetyListener): Promise<SafetySubscription>;
  close(): void;
}

export interface SafetyHubOptions {
  connection: SafetyConnection;
  /** Milliseconds since the epoch. */
  now: () => number;
  /** Mints opened (subscribed and first read) at once; the rest wait. Defaults to 3. */
  maxConcurrentOpens?: number;
  log?: (message: string) => void;
}

/**
 * Each open sends an `accountSubscribe` and a `getAccountInfo`. Opening a whole watchlist at once
 * bursts past the RPC plan's per-second limit (web3.js then retries 429s with backoff).
 */
export const SAFETY_HUB_OPEN_CONCURRENCY = 3;

/** setTimeout fires at once for delays above 2^31 - 1 ms; longer waits are re-armed. */
const MAX_TIMER_DELAY_MS = 2 ** 31 - 1;

interface Entry {
  mint: string;
  listeners: Set<SafetyListener>;
  report?: TokenSafetyReport;
  state?: DecodedMintState;
  subscriptionId?: number;
  timers: ReturnType<typeof setTimeout>[];
  ready: Promise<void>;
}

function unref(timer: unknown): void {
  (timer as { unref?: () => void } | undefined)?.unref?.();
}

/**
 * Times (Unix seconds) at which `evaluateMintSafety` can change its answer without an account
 * change: the window opens at effectiveTs - 900, the multiplier switches at effectiveTs, and the
 * window closes one second after effectiveTs + 900 because the guard window is inclusive.
 */
export function safetyBoundaries(state: DecodedMintState): number[] {
  const effectiveTs = Number(state.scaledUiAmount?.newMultiplierEffectiveTimestamp ?? 0);
  if (!(effectiveTs > 0)) return [];
  return [
    effectiveTs - MULTIPLIER_GUARD_WINDOW_SEC,
    effectiveTs,
    effectiveTs + MULTIPLIER_GUARD_WINDOW_SEC + 1,
  ];
}

/**
 * Live Token2022SafetyGuard reports per mint, shared by every SSE client. One Solana
 * `accountSubscribe` per mint, reference-counted. Pushes a new report when the mint account
 * changes and when the clock crosses a multiplier transition boundary.
 */
export function createSafetyHub(options: SafetyHubOptions): SafetyHub {
  const { connection, now } = options;
  const log = options.log ?? ((message: string) => console.warn(`[bff] safety hub: ${message}`));
  const entries = new Map<string, Entry>();
  const limitOpen = createLimiter(options.maxConcurrentOpens ?? SAFETY_HUB_OPEN_CONCURRENCY);

  function nowSec(): number {
    return Math.floor(now() / 1000);
  }

  function publish(entry: Entry, report: TokenSafetyReport): void {
    if (entry.report && JSON.stringify(entry.report) === JSON.stringify(report)) return;
    entry.report = report;
    for (const listener of entry.listeners) {
      try {
        listener(report);
      } catch {
        log(`listener failed for ${entry.mint}`);
      }
    }
  }

  function clearTimers(entry: Entry): void {
    for (const timer of entry.timers) clearTimeout(timer);
    entry.timers = [];
  }

  function reevaluate(entry: Entry): void {
    if (entries.get(entry.mint) !== entry || !entry.state) return;
    publish(entry, evaluateMintSafety(entry.state, nowSec()));
    schedule(entry);
  }

  function schedule(entry: Entry): void {
    clearTimers(entry);
    if (!entry.state) return;
    const nowMs = now();
    for (const boundary of safetyBoundaries(entry.state)) {
      const delay = boundary * 1000 - nowMs;
      if (delay <= 0) continue;
      const timer = setTimeout(() => reevaluate(entry), Math.min(delay, MAX_TIMER_DELAY_MS));
      unref(timer);
      entry.timers.push(timer);
    }
  }

  function onAccountChange(entry: Entry, account: AccountInfo<Buffer>): void {
    if (entries.get(entry.mint) !== entry) return;
    let state: DecodedMintState;
    try {
      state = decodeMintAccount(entry.mint, account);
    } catch {
      log(`cannot decode an account update for ${entry.mint}`);
      return;
    }
    entry.state = state;
    publish(entry, evaluateMintSafety(state, nowSec()));
    schedule(entry);
  }

  function teardown(entry: Entry): void {
    if (entries.get(entry.mint) === entry) entries.delete(entry.mint);
    clearTimers(entry);
    entry.listeners.clear();
    const id = entry.subscriptionId;
    entry.subscriptionId = undefined;
    if (id !== undefined) {
      connection.removeAccountChangeListener(id).catch(() => {
        log(`removeAccountChangeListener failed for ${entry.mint}`);
      });
    }
  }

  async function load(entry: Entry): Promise<void> {
    // Read through a wrapper so one RPC call gives both the report (with inspect's error
    // mapping) and the decoded state the boundary timers need.
    const read: { account: AccountInfo<Buffer> | null } = { account: null };
    const reader: MintAccountReader = {
      getAccountInfo: async (...args) => {
        read.account = await connection.getAccountInfo(...args);
        return read.account;
      },
    };
    const report = await inspectRwaMintSafety(reader, entry.mint, now);
    if (entry.state) return; // An account change arrived meanwhile and is newer.
    if (read.account) entry.state = decodeMintAccount(entry.mint, read.account);
    entry.report = report;
    schedule(entry);
  }

  async function start(entry: Entry, pubkey: PublicKey): Promise<void> {
    if (entries.get(entry.mint) !== entry) {
      throw new Error(`the safety hub closed before ${entry.mint} was read`);
    }
    try {
      // Subscribe before the first read so no change slips between the two.
      entry.subscriptionId = connection.onAccountChange(
        pubkey,
        (account) => onAccountChange(entry, account),
        { commitment: 'confirmed', encoding: 'base64' },
      );
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new UpstreamError(
        'solana-rpc',
        null,
        `accountSubscribe(${entry.mint}) failed: ${detail}`,
        { cause: error },
      );
    }
    await load(entry);
  }

  function open(mint: string): Entry {
    const pubkey = parseMintAddress(mint);
    const entry: Entry = { mint, listeners: new Set(), timers: [], ready: Promise.resolve() };
    entries.set(mint, entry);
    entry.ready = limitOpen(() => start(entry, pubkey)).catch((error: unknown) => {
      teardown(entry);
      throw error;
    });
    return entry;
  }

  return {
    async subscribe(mint, listener) {
      const entry = entries.get(mint) ?? open(mint);
      // One wrapper per subscription, so the same function subscribed twice counts twice.
      const own: SafetyListener = (report) => listener(report);
      entry.listeners.add(own);
      try {
        await entry.ready;
      } catch (error) {
        entry.listeners.delete(own);
        throw error;
      }
      if (!entry.report) throw new Error(`no safety report for ${mint}`);

      let active = true;
      return {
        snapshot: entry.report,
        unsubscribe() {
          if (!active) return;
          active = false;
          entry.listeners.delete(own);
          if (entry.listeners.size === 0) teardown(entry);
        },
      };
    },

    close() {
      for (const entry of [...entries.values()]) teardown(entry);
    },
  };
}
