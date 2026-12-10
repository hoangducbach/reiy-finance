import { SOLANA_SAFETY_POLL_DEFAULT_MS } from '@reiy/config';
import { UpstreamError } from '@reiy/core';
import type { TokenSafetyReport } from '@reiy/core';
import {
  MULTIPLIER_GUARD_WINDOW_SEC,
  decodeMintAccount,
  evaluateMintSafety,
  inspectRwaMintSafety,
  inspectRwaMintSafetyMany,
  parseMintAddress,
} from '@reiy/solana';
import type { DecodedMintState, MintAccountReader, MultipleMintAccountReader } from '@reiy/solana';
import type { AccountInfo, PublicKey } from '@solana/web3.js';
import { createLimiter } from '@/server/limit';

/** The Connection methods the `subscribe` transport uses; a web3.js `Connection` satisfies it. */
export interface SafetyConnection extends MintAccountReader {
  onAccountChange(
    publicKey: PublicKey,
    callback: (accountInfo: AccountInfo<Buffer>) => void,
    config: { commitment: 'confirmed'; encoding: 'base64' },
  ): number;
  removeAccountChangeListener(id: number): Promise<void>;
}

/** The Connection method the `poll` transport uses; a web3.js `Connection` satisfies it. */
export type PollSafetyConnection = MultipleMintAccountReader;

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

interface CommonOptions {
  /** Milliseconds since the epoch. Timers come from the global `setTimeout` (fake in tests). */
  now: () => number;
  log?: (message: string) => void;
}

/**
 * `poll` (default): one shared timer reads every watched mint with `getMultipleAccountsInfo`
 * (one request per 100 mints) every `pollMs`. Safe on rate-limited RPC plans.
 */
export interface PollSafetyHubOptions extends CommonOptions {
  transport?: 'poll';
  connection: PollSafetyConnection;
  /** Defaults to {@link SOLANA_SAFETY_POLL_DEFAULT_MS}. */
  pollMs?: number;
}

/**
 * `subscribe`: one `accountSubscribe` per mint, pushed by the RPC node. Only for RPC plans with
 * WebSocket headroom: web3.js re-sends a failed `accountSubscribe` at once and forever (see
 * {@link guardSubscribeRetries}), so a single rate-limit error can become a request storm.
 */
export interface SubscribeSafetyHubOptions extends CommonOptions {
  transport: 'subscribe';
  connection: SafetyConnection;
  /** Mints opened (subscribed and first read) at once; the rest wait. Defaults to 3. */
  maxConcurrentOpens?: number;
}

export type SafetyHubOptions = PollSafetyHubOptions | SubscribeSafetyHubOptions;

/**
 * Each open sends an `accountSubscribe` and a `getAccountInfo`. Opening a whole watchlist at once
 * bursts past the RPC plan's per-second limit (web3.js then retries 429s with backoff).
 */
export const SAFETY_HUB_OPEN_CONCURRENCY = 3;

/** New mints wait this long so subscribers arriving together share one first read. */
export const SAFETY_POLL_DEBOUNCE_MS = 50;
/** Batches never start closer together than this, whatever subscribers do. */
export const SAFETY_POLL_MIN_GAP_MS = 1_000;
/** The poll interval doubles after each failed read, up to this. */
export const SAFETY_POLL_MAX_BACKOFF_MS = 60_000;

/** setTimeout fires at once for delays above 2^31 - 1 ms; longer waits are re-armed. */
const MAX_TIMER_DELAY_MS = 2 ** 31 - 1;

interface Entry {
  mint: string;
  listeners: Set<SafetyListener>;
  report?: TokenSafetyReport;
  state?: DecodedMintState;
  timers: ReturnType<typeof setTimeout>[];
  ready: Promise<void>;
}

function unref(timer: unknown): void {
  (timer as { unref?: () => void } | undefined)?.unref?.();
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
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
 * Report bookkeeping shared by both transports: pushes a report to listeners only when it
 * changed, and re-evaluates at multiplier window boundaries so canTrade flips on time between
 * reads.
 */
function createReports<E extends Entry>(
  entries: Map<string, E>,
  now: () => number,
  log: (message: string) => void,
) {
  const nowSec = (): number => Math.floor(now() / 1000);

  function publish(entry: E, report: TokenSafetyReport): void {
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

  function clearTimers(entry: E): void {
    for (const timer of entry.timers) clearTimeout(timer);
    entry.timers = [];
  }

  function reevaluate(entry: E): void {
    if (entries.get(entry.mint) !== entry || !entry.state) return;
    publish(entry, evaluateMintSafety(entry.state, nowSec()));
    schedule(entry);
  }

  function schedule(entry: E): void {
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

  /** Applies a freshly read state: publishes its report and re-arms the boundary timers. */
  function apply(entry: E, state: DecodedMintState): void {
    entry.state = state;
    publish(entry, evaluateMintSafety(state, nowSec()));
    schedule(entry);
  }

  return { publish, clearTimers, schedule, apply, nowSec };
}

/** The `subscribe()` both transports share: register, wait for the first read, hand out. */
async function subscribeEntry<E extends Entry>(
  entry: E,
  listener: SafetyListener,
  teardown: (entry: E) => void,
): Promise<SafetySubscription> {
  // One wrapper per subscription, so the same function subscribed twice counts twice.
  const own: SafetyListener = (report) => listener(report);
  entry.listeners.add(own);
  try {
    await entry.ready;
  } catch (error) {
    entry.listeners.delete(own);
    throw error;
  }
  if (!entry.report) throw new Error(`no safety report for ${entry.mint}`);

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
}

/**
 * Live Token2022SafetyGuard reports per mint, shared by every SSE client and pushed to them
 * only when a report changes or the clock crosses a multiplier transition boundary. The
 * upstream transport is `poll` by default (batched reads on a shared timer) or `subscribe`
 * (one `accountSubscribe` per mint, reference-counted).
 */
export function createSafetyHub(options: SafetyHubOptions): SafetyHub {
  const log = options.log ?? ((message: string) => console.warn(`[bff] safety hub: ${message}`));
  return options.transport === 'subscribe'
    ? createSubscribeHub(options, log)
    : createPollHub(options, log);
}

interface PollEntry extends Entry {
  /** Set until the first read settles `ready`. */
  firstRead?: { resolve: () => void; reject: (error: Error) => void };
}

function createPollHub(options: PollSafetyHubOptions, log: (message: string) => void): SafetyHub {
  const { connection, now } = options;
  const baseMs = options.pollMs ?? SOLANA_SAFETY_POLL_DEFAULT_MS;
  const entries = new Map<string, PollEntry>();
  const reports = createReports(entries, now, log);
  let intervalMs = baseMs;
  let busy = false;
  let closed = false;
  let lastStartMs = -Infinity;
  let nextTickMs = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timerDueMs = Infinity;

  function stopTimer(): void {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    timerDueMs = Infinity;
  }

  /** Arms the one shared timer: soon for unread mints, else at the next poll tick. */
  function arm(): void {
    if (closed || busy) return;
    if (entries.size === 0) {
      stopTimer();
      return;
    }
    const nowMs = now();
    const unread = [...entries.values()].some((entry) => entry.firstRead);
    const dueMs = unread
      ? Math.max(nowMs + SAFETY_POLL_DEBOUNCE_MS, lastStartMs + SAFETY_POLL_MIN_GAP_MS)
      : Math.max(nowMs, nextTickMs);
    // Keep an earlier timer, so a stream of new subscribers cannot push the read back.
    if (timer !== undefined && timerDueMs <= dueMs) return;
    stopTimer();
    timerDueMs = dueMs;
    timer = setTimeout(
      () => {
        timer = undefined;
        timerDueMs = Infinity;
        void poll();
      },
      Math.min(dueMs - nowMs, MAX_TIMER_DELAY_MS),
    );
    unref(timer);
  }

  async function poll(): Promise<void> {
    if (closed || entries.size === 0) return;
    busy = true;
    lastStartMs = now();
    const mints = [...entries.keys()];
    // Keep the raw accounts so the boundary timers get decoded state from the same read.
    const accounts = new Map<string, AccountInfo<Buffer> | null>();
    const reader: PollSafetyConnection = {
      getMultipleAccountsInfo: async (keys, commitment) => {
        const infos = await connection.getMultipleAccountsInfo(keys, commitment);
        keys.forEach((key, index) => accounts.set(key.toBase58(), infos[index] ?? null));
        return infos;
      },
    };
    let results: Awaited<ReturnType<typeof inspectRwaMintSafetyMany>>;
    try {
      results = await inspectRwaMintSafetyMany(reader, mints, now);
    } catch (cause) {
      // inspectRwaMintSafetyMany reports per mint and should not throw; never stall the timer.
      const error = new UpstreamError('solana-rpc', null, describeError(cause), { cause });
      results = new Map(mints.map((mint) => [mint, { ok: false, error }]));
    } finally {
      busy = false;
    }

    let failed = false;
    for (const [mint, result] of results) {
      const entry = entries.get(mint);
      if (!entry) continue; // Unsubscribed while the read was in flight.
      const account = accounts.get(mint);
      if (result.ok && account) {
        const first = entry.firstRead;
        if (first) {
          // The first report is the snapshot, not an update.
          entry.firstRead = undefined;
          entry.report = result.report;
          entry.state = decodeMintAccount(mint, account);
          reports.schedule(entry);
          first.resolve();
        } else {
          reports.apply(entry, decodeMintAccount(mint, account));
        }
        continue;
      }
      const error = result.ok ? new Error(`no account read for ${mint}`) : result.error;
      if (error instanceof UpstreamError) failed = true;
      if (entry.firstRead) {
        entry.firstRead.reject(error);
        entry.firstRead = undefined;
        teardown(entry);
      } else {
        // Keep the last known report: a stale answer beats none, and trades re-read anyway.
        log(`safety read failed for ${mint}, keeping its last report: ${describeError(error)}`);
      }
    }

    intervalMs = failed ? Math.min(intervalMs * 2, SAFETY_POLL_MAX_BACKOFF_MS) : baseMs;
    if (failed) log(`safety read failed, next read in ${intervalMs} ms`);
    nextTickMs = now() + intervalMs;
    arm();
  }

  function teardown(entry: PollEntry): void {
    if (entries.get(entry.mint) === entry) entries.delete(entry.mint);
    reports.clearTimers(entry);
    entry.listeners.clear();
    entry.firstRead?.reject(new Error(`the safety hub closed before ${entry.mint} was read`));
    entry.firstRead = undefined;
    if (entries.size === 0) stopTimer();
  }

  function open(mint: string): PollEntry {
    parseMintAddress(mint); // InvalidMintAddressError before anything is registered.
    const entry: PollEntry = {
      mint,
      listeners: new Set(),
      timers: [],
      ready: Promise.resolve(),
    };
    entry.ready = new Promise<void>((resolve, reject) => {
      entry.firstRead = { resolve, reject };
    });
    entries.set(mint, entry);
    arm();
    return entry;
  }

  return {
    async subscribe(mint, listener) {
      if (closed) throw new Error('the safety hub is closed');
      const entry = entries.get(mint) ?? open(mint);
      return subscribeEntry(entry, listener, teardown);
    },

    close() {
      closed = true;
      stopTimer();
      for (const entry of [...entries.values()]) teardown(entry);
    },
  };
}

interface SubscribeEntry extends Entry {
  subscriptionId?: number;
}

function createSubscribeHub(
  options: SubscribeSafetyHubOptions,
  log: (message: string) => void,
): SafetyHub {
  const { connection, now } = options;
  const entries = new Map<string, SubscribeEntry>();
  const reports = createReports(entries, now, log);
  const limitOpen = createLimiter(options.maxConcurrentOpens ?? SAFETY_HUB_OPEN_CONCURRENCY);

  function onAccountChange(entry: SubscribeEntry, account: AccountInfo<Buffer>): void {
    if (entries.get(entry.mint) !== entry) return;
    let state: DecodedMintState;
    try {
      state = decodeMintAccount(entry.mint, account);
    } catch {
      log(`cannot decode an account update for ${entry.mint}`);
      return;
    }
    reports.apply(entry, state);
  }

  function teardown(entry: SubscribeEntry): void {
    if (entries.get(entry.mint) === entry) entries.delete(entry.mint);
    reports.clearTimers(entry);
    entry.listeners.clear();
    const id = entry.subscriptionId;
    entry.subscriptionId = undefined;
    if (id !== undefined) {
      connection.removeAccountChangeListener(id).catch(() => {
        log(`removeAccountChangeListener failed for ${entry.mint}`);
      });
    }
  }

  async function load(entry: SubscribeEntry): Promise<void> {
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
    reports.schedule(entry);
  }

  async function start(entry: SubscribeEntry, pubkey: PublicKey): Promise<void> {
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
      throw new UpstreamError(
        'solana-rpc',
        null,
        `accountSubscribe(${entry.mint}) failed: ${describeError(error)}`,
        { cause: error },
      );
    }
    await load(entry);
  }

  function open(mint: string): SubscribeEntry {
    const pubkey = parseMintAddress(mint);
    const entry: SubscribeEntry = {
      mint,
      listeners: new Set(),
      timers: [],
      ready: Promise.resolve(),
    };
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
      return subscribeEntry(entry, listener, teardown);
    },

    close() {
      for (const entry of [...entries.values()]) teardown(entry);
    },
  };
}

/** The part of web3.js's internal `RpcWebSocketClient` that {@link guardSubscribeRetries} wraps. */
interface RpcWebSocketCall {
  call: (method: string, ...rest: unknown[]) => Promise<unknown>;
}

const GUARDED = Symbol.for('reiy.solana.subscribeRetryGuard');

export interface SubscribeRetryGuardOptions {
  /** First delay after a failed subscribe; doubles per consecutive failure. Defaults to 1 s. */
  minDelayMs?: number;
  /** Defaults to {@link SAFETY_POLL_MAX_BACKOFF_MS}. */
  maxDelayMs?: number;
  log?: (message: string) => void;
}

/**
 * Backs off failed `*Subscribe` calls on a web3.js `Connection`'s WebSocket.
 *
 * Why: web3.js 1.x (`Connection._updateSubscriptions`) puts a subscription back to `pending`
 * and re-sends it at once when the server answers with an error, with no backoff or limit. On a
 * rate-limited plan one `-32007 15/second request limit reached` becomes an endless storm, one
 * request per round trip per mint, which also starves the HTTP reads. Holding the failed call's
 * rejection for an exponentially growing delay spaces those retries out.
 *
 * Reaches into the private `_rpcWebSocket` (web3.js 1.99): returns false and changes nothing
 * when that shape is missing. Idempotent.
 */
export function guardSubscribeRetries(
  connection: object,
  options: SubscribeRetryGuardOptions = {},
): boolean {
  const ws = (connection as { _rpcWebSocket?: Partial<RpcWebSocketCall> & { [GUARDED]?: true } })
    ._rpcWebSocket;
  const log = options.log ?? ((message: string) => console.warn(`[bff] ${message}`));
  if (!ws || typeof ws.call !== 'function') {
    log('cannot guard accountSubscribe retries: unexpected web3.js Connection internals');
    return false;
  }
  if (ws[GUARDED]) return true;
  const minDelayMs = options.minDelayMs ?? 1_000;
  const maxDelayMs = options.maxDelayMs ?? SAFETY_POLL_MAX_BACKOFF_MS;
  const call = ws.call.bind(ws);
  let failures = 0;
  ws.call = async (method, ...rest) => {
    if (!/[a-z]Subscribe$/.test(method)) return call(method, ...rest);
    try {
      const result = await call(method, ...rest);
      failures = 0;
      return result;
    } catch (error) {
      failures += 1;
      const delay = Math.min(minDelayMs * 2 ** (failures - 1), maxDelayMs);
      log(`${method} failed (${failures} in a row), retrying in ${delay} ms`);
      await new Promise((resolve) => setTimeout(resolve, delay));
      throw error;
    }
  };
  ws[GUARDED] = true;
  return true;
}
