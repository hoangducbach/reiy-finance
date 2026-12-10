import { SOLANA_SAFETY_POLL_DEFAULT_MS } from '@reiy/config';
import { UpstreamError } from '@reiy/core';
import type { TokenSafetyReport } from '@reiy/core';
import { MintAccountNotFoundError } from '@reiy/solana';
import { Connection, PublicKey } from '@solana/web3.js';
import type { AccountInfo } from '@solana/web3.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SAFETY_POLL_DEBOUNCE_MS,
  SAFETY_POLL_MIN_GAP_MS,
  createSafetyHub,
  guardSubscribeRetries,
  safetyBoundaries,
} from '@/server/streams/safety';
import type { PollSafetyConnection, SafetyConnection, SafetyHub } from '@/server/streams/safety';

const MINT = new PublicKey(new Uint8Array(32).fill(1)).toBase58();
const TOKEN_2022 = new PublicKey('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');
const EFFECTIVE_TS = 1_800_000_000;
const WINDOW = 900;

// Token-2022 layout: 82-byte base mint, padding to 165, account type byte, then TLV entries.
// Extension type ids are on-chain constants (spl-token ExtensionType).
const SCALED_UI_AMOUNT_CONFIG = 25;
const PAUSABLE_CONFIG = 26;

function encodeMint(options: { paused?: boolean; effectiveTs?: number; decimals?: number }) {
  const scaled = Buffer.alloc(56);
  scaled.writeDoubleLE(1, 32);
  scaled.writeBigUInt64LE(BigInt(options.effectiveTs ?? 0), 40);
  scaled.writeDoubleLE(2, 48);
  const pausable = Buffer.alloc(33);
  pausable.writeUInt8(options.paused ? 1 : 0, 32);

  const tlv = (type: number, value: Buffer) => {
    const header = Buffer.alloc(4);
    header.writeUInt16LE(type, 0);
    header.writeUInt16LE(value.length, 2);
    return Buffer.concat([header, value]);
  };
  const base = Buffer.alloc(166);
  base.writeUInt8(options.decimals ?? 8, 44);
  base.writeUInt8(1, 45); // initialized
  base.writeUInt8(1, 165); // AccountType.Mint
  return Buffer.concat([
    base,
    tlv(SCALED_UI_AMOUNT_CONFIG, scaled),
    tlv(PAUSABLE_CONFIG, pausable),
  ]);
}

function account(options: Parameters<typeof encodeMint>[0]): AccountInfo<Buffer> {
  return { owner: TOKEN_2022, data: encodeMint(options), executable: false, lamports: 1 };
}

function fakeConnection(initial: AccountInfo<Buffer> | null) {
  const callbacks = new Map<number, (info: AccountInfo<Buffer>) => void>();
  let nextId = 1;
  const connection = {
    getAccountInfo: vi.fn(async () => initial),
    onAccountChange: vi.fn<SafetyConnection['onAccountChange']>((_key, callback) => {
      const id = nextId++;
      callbacks.set(id, callback);
      return id;
    }),
    removeAccountChangeListener: vi.fn(async (id: number) => {
      callbacks.delete(id);
    }),
  } satisfies SafetyConnection;
  const change = (info: AccountInfo<Buffer>) => {
    for (const callback of callbacks.values()) callback(info);
  };
  return { connection, callbacks, change };
}

let clock = 0;

function setup(initial: AccountInfo<Buffer> | null) {
  const fake = fakeConnection(initial);
  const hub = createSafetyHub({
    transport: 'subscribe',
    connection: fake.connection,
    now: () => clock,
    log: () => undefined,
  });
  return { ...fake, hub };
}

beforeEach(() => {
  vi.useFakeTimers();
  clock = (EFFECTIVE_TS - 3_600) * 1000;
  // Keep the injected clock and the fake timers in step.
  vi.setSystemTime(clock);
});

afterEach(() => {
  vi.useRealTimers();
});

async function advance(ms: number) {
  clock += ms;
  await vi.advanceTimersByTimeAsync(ms);
}

describe('createSafetyHub (subscribe transport)', () => {
  it('returns the initial report and subscribes once per mint with confirmed base64', async () => {
    const { hub, connection } = setup(account({ effectiveTs: EFFECTIVE_TS }));
    const [a, b] = await Promise.all([
      hub.subscribe(MINT, () => undefined),
      hub.subscribe(MINT, () => undefined),
    ]);

    expect(a.snapshot).toMatchObject({ mint: MINT, canTrade: true, activeMultiplier: 1 });
    expect(b.snapshot).toEqual(a.snapshot);
    expect(connection.onAccountChange).toHaveBeenCalledTimes(1);
    expect(connection.onAccountChange.mock.calls[0]?.[2]).toEqual({
      commitment: 'confirmed',
      encoding: 'base64',
    });
    expect(connection.getAccountInfo).toHaveBeenCalledTimes(1);
    hub.close();
  });

  it('pushes a new report when the mint account changes, and only when it differs', async () => {
    const { hub, change } = setup(account({}));
    const reports: TokenSafetyReport[] = [];
    await hub.subscribe(MINT, (report) => reports.push(report));

    change(account({ paused: true }));
    change(account({ paused: true }));
    change({ ...account({}), data: Buffer.alloc(3) }); // undecodable: ignored

    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({
      isPaused: true,
      canTrade: false,
      blockReason: 'MINT_PAUSED_BY_ISSUER',
    });
    hub.close();
  });

  it('flips canTrade at the multiplier window boundaries without an account change', async () => {
    const { hub } = setup(account({ effectiveTs: EFFECTIVE_TS }));
    const reports: TokenSafetyReport[] = [];
    const sub = await hub.subscribe(MINT, (report) => reports.push(report));
    expect(sub.snapshot.canTrade).toBe(true);

    // One second before the window opens: nothing yet.
    await advance((3_600 - WINDOW - 1) * 1000);
    expect(reports).toHaveLength(0);
    await advance(1_000);
    expect(reports.at(-1)).toMatchObject({
      canTrade: false,
      inMultiplierTransitionWindow: true,
      blockReason: 'MULTIPLIER_TRANSITION_WINDOW',
      activeMultiplier: 1,
    });

    await advance(WINDOW * 1000);
    expect(reports.at(-1)).toMatchObject({ canTrade: false, activeMultiplier: 2 });

    // The window is inclusive: still blocked at effectiveTs + 900, open one second later.
    await advance(WINDOW * 1000);
    expect(reports.at(-1)?.canTrade).toBe(false);
    await advance(1_000);
    expect(reports.at(-1)).toMatchObject({ canTrade: true, inMultiplierTransitionWindow: false });
    expect(reports).toHaveLength(3);
    expect(vi.getTimerCount()).toBe(0);
    hub.close();
  });

  it('reschedules the timers when an account change moves the effective time', async () => {
    const { hub, change } = setup(account({ effectiveTs: EFFECTIVE_TS }));
    const reports: TokenSafetyReport[] = [];
    await hub.subscribe(MINT, (report) => reports.push(report));
    change(account({ effectiveTs: EFFECTIVE_TS + 86_400 }));

    await advance(3_600 * 1000);
    expect(reports).toEqual([]);
    hub.close();
  });

  it('removes the account listener and timers when the last client leaves', async () => {
    const { hub, connection, callbacks } = setup(account({ effectiveTs: EFFECTIVE_TS }));
    const listener = vi.fn();
    const a = await hub.subscribe(MINT, listener);
    const b = await hub.subscribe(MINT, listener);

    a.unsubscribe();
    expect(connection.removeAccountChangeListener).not.toHaveBeenCalled();
    b.unsubscribe();
    b.unsubscribe();
    expect(connection.removeAccountChangeListener).toHaveBeenCalledTimes(1);
    expect(connection.removeAccountChangeListener).toHaveBeenCalledWith(1);
    expect(callbacks.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);

    await advance(7_200 * 1000);
    expect(listener).not.toHaveBeenCalled();
  });

  it('rejects like inspectRwaMintSafety and cleans up, so a later subscribe retries', async () => {
    const { hub, connection } = setup(null);
    await expect(hub.subscribe(MINT, () => undefined)).rejects.toBeInstanceOf(
      MintAccountNotFoundError,
    );
    expect(connection.removeAccountChangeListener).toHaveBeenCalledWith(1);

    connection.getAccountInfo.mockResolvedValueOnce(account({}));
    const sub = await hub.subscribe(MINT, () => undefined);
    expect(sub.snapshot.mint).toBe(MINT);
    expect(connection.onAccountChange).toHaveBeenCalledTimes(2);
    hub.close();
  });

  it('opens at most maxConcurrentOpens mints at once and serves every subscriber', async () => {
    const fake = fakeConnection(null);
    let inFlight = 0;
    let maxInFlight = 0;
    fake.connection.getAccountInfo.mockImplementation(async () => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 10));
      inFlight -= 1;
      return account({});
    });
    const hub = createSafetyHub({
      transport: 'subscribe',
      connection: fake.connection,
      now: () => clock,
      maxConcurrentOpens: 2,
      log: () => undefined,
    });
    const mints = [2, 3, 4, 5, 6].map((byte) =>
      new PublicKey(new Uint8Array(32).fill(byte)).toBase58(),
    );

    const pending = Promise.all(mints.map((mint) => hub.subscribe(mint, () => undefined)));
    expect(fake.connection.onAccountChange).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(100);
    const subs = await pending;

    expect(maxInFlight).toBe(2);
    expect(subs.map((sub) => sub.snapshot.mint)).toEqual(mints);
    expect(fake.connection.onAccountChange).toHaveBeenCalledTimes(5);
    hub.close();
  });

  it('rejects a subscriber still waiting for its turn when the hub closes', async () => {
    const { connection } = fakeConnection(account({}));
    const hub = createSafetyHub({
      transport: 'subscribe',
      connection,
      now: () => clock,
      maxConcurrentOpens: 1,
    });
    const first = hub.subscribe(MINT, () => undefined);
    const other = new PublicKey(new Uint8Array(32).fill(2)).toBase58();
    const waiting = hub.subscribe(other, () => undefined);

    hub.close();

    await expect(waiting).rejects.toThrow('closed');
    await first.catch(() => undefined);
    expect(connection.onAccountChange).toHaveBeenCalledTimes(1);
  });

  it('rejects an invalid mint before any RPC call', async () => {
    const { hub, connection } = setup(account({}));
    await expect(hub.subscribe('not-a-mint', () => undefined)).rejects.toThrow();
    expect(connection.onAccountChange).not.toHaveBeenCalled();
    expect(connection.getAccountInfo).not.toHaveBeenCalled();
  });
});

describe('safetyBoundaries', () => {
  it('is empty without a scheduled multiplier change', () => {
    expect(
      safetyBoundaries({
        mint: MINT,
        isToken2022: true,
        decimals: 8,
        paused: false,
        scaledUiAmount: { multiplier: 1, newMultiplier: 1, newMultiplierEffectiveTimestamp: 0n },
        permanentDelegate: null,
        transferHookProgramId: null,
      }),
    ).toEqual([]);
  });
});

/**
 * A real web3.js Connection whose WebSocket answers every subscribe with QuickNode's rate-limit
 * error after a 3 ms round trip, and whose HTTP reads are counted fakes. Reproduces the
 * production storm: web3.js re-sends a failed `accountSubscribe` at once, forever.
 */
function rateLimitedConnection(initial: AccountInfo<Buffer>) {
  const connection = new Connection('http://127.0.0.1:1', {
    commitment: 'confirmed',
    wsEndpoint: 'ws://127.0.0.1:1',
  });
  const ws = (connection as unknown as { _rpcWebSocket: RpcWebSocketLike })._rpcWebSocket;
  ws.connect = () => {
    setTimeout(() => ws.emit('open'), 1);
  };
  ws.notify = async () => undefined;
  ws.close = () => undefined;
  const wsCalls = vi.fn(
    (method: string) =>
      new Promise<number>((_resolve, reject) => {
        setTimeout(() => {
          reject({ code: -32007, message: `15/second request limit reached (${method})` });
        }, 3);
      }),
  );
  ws.call = wsCalls;
  const getAccountInfo = vi
    .spyOn(connection, 'getAccountInfo')
    .mockImplementation(async () => initial);
  const getMultipleAccountsInfo = vi
    .spyOn(connection, 'getMultipleAccountsInfo')
    .mockImplementation(async (keys) => keys.map(() => initial));
  const requests = () =>
    wsCalls.mock.calls.length +
    getAccountInfo.mock.calls.length +
    getMultipleAccountsInfo.mock.calls.length;
  return { connection, wsCalls, getAccountInfo, getMultipleAccountsInfo, requests };
}

interface RpcWebSocketLike {
  connect: () => void;
  notify: (method: string) => Promise<void>;
  close: () => void;
  call: (method: string, params?: unknown) => Promise<unknown>;
  emit: (event: string, ...args: unknown[]) => boolean;
}

describe('safety hub RPC budget (regression: accountSubscribe -32007 retry storm)', () => {
  const MINTS = [7, 8, 9].map((byte) => new PublicKey(new Uint8Array(32).fill(byte)).toBase58());

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('stays within a few requests per minute on a rate-limited RPC with the default transport', async () => {
    const rpc = rateLimitedConnection(account({}));
    const hub = createSafetyHub({
      connection: rpc.connection,
      now: () => Date.now(),
      log: () => undefined,
    });

    const subs = await Promise.all(
      MINTS.map(async (mint) => {
        const pending = hub.subscribe(mint, () => undefined);
        await advance(100);
        return pending;
      }),
    );
    expect(subs.map((sub) => sub.snapshot.mint)).toEqual(MINTS);

    const before = rpc.requests();
    await advance(30_000);
    // 3 mints, 30 s: one batched read per 10 s poll. The storm sent thousands.
    expect(rpc.requests() - before).toBeLessThanOrEqual(4);
    expect(rpc.wsCalls).not.toHaveBeenCalled();
    hub.close();
  });
});

describe('createSafetyHub (poll transport, the default)', () => {
  const mintOf = (index: number) => {
    const bytes = new Uint8Array(32);
    bytes[0] = 100;
    bytes[1] = Math.floor(index / 256);
    bytes[2] = index % 256;
    return new PublicKey(bytes).toBase58();
  };

  function pollSetup(options: { pollMs?: number } = {}) {
    const accounts = new Map<string, AccountInfo<Buffer> | null>();
    let failing = false;
    const getMultipleAccountsInfo = vi.fn(async (keys: PublicKey[], _commitment?: unknown) => {
      if (failing) throw new Error('429 Too Many Requests');
      return keys.map((key) => accounts.get(key.toBase58()) ?? null);
    });
    const logs: string[] = [];
    const hub = createSafetyHub({
      connection: { getMultipleAccountsInfo } as unknown as PollSafetyConnection,
      // The fake timers' clock, so time read inside a timer callback is that callback's time.
      now: () => Date.now(),
      log: (message) => logs.push(message),
      ...options,
    });
    return {
      hub,
      accounts,
      getMultipleAccountsInfo,
      logs,
      fail: (value: boolean) => {
        failing = value;
      },
    };
  }

  /** Subscribes and lets the debounced first read run. */
  async function subscribeAll(
    hub: SafetyHub,
    mints: string[],
    listener: (report: TokenSafetyReport) => void = () => undefined,
  ) {
    const pending = Promise.all(mints.map((mint) => hub.subscribe(mint, listener)));
    await advance(SAFETY_POLL_DEBOUNCE_MS);
    return pending;
  }

  it('reads every watched mint with one batched request per interval', async () => {
    const { hub, accounts, getMultipleAccountsInfo } = pollSetup();
    const mints = Array.from({ length: 40 }, (_, index) => mintOf(index));
    for (const mint of mints) accounts.set(mint, account({}));

    const subs = await subscribeAll(hub, mints);
    expect(subs.map((sub) => sub.snapshot.mint)).toEqual(mints);
    expect(getMultipleAccountsInfo).toHaveBeenCalledTimes(1);
    expect(getMultipleAccountsInfo.mock.calls[0]?.[0]).toHaveLength(40);
    expect(getMultipleAccountsInfo.mock.calls[0]?.[1]).toBe('confirmed');

    await advance(SOLANA_SAFETY_POLL_DEFAULT_MS - 1);
    expect(getMultipleAccountsInfo).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(getMultipleAccountsInfo).toHaveBeenCalledTimes(2);
    // One minute: 6 requests for 40 mints (the subscribe transport sent 40 subscribes plus 40
    // reads up front, and a storm on any error).
    await advance(60_000 - SOLANA_SAFETY_POLL_DEFAULT_MS);
    expect(getMultipleAccountsInfo).toHaveBeenCalledTimes(7);
    hub.close();
  });

  it('splits more than 100 mints into requests of at most 100', async () => {
    const { hub, accounts, getMultipleAccountsInfo } = pollSetup();
    const mints = Array.from({ length: 150 }, (_, index) => mintOf(index));
    for (const mint of mints) accounts.set(mint, account({}));

    await subscribeAll(hub, mints);
    expect(getMultipleAccountsInfo.mock.calls.map(([keys]) => keys.length)).toEqual([100, 50]);
    await advance(SOLANA_SAFETY_POLL_DEFAULT_MS);
    expect(getMultipleAccountsInfo).toHaveBeenCalledTimes(4);
    hub.close();
  });

  it('uses the configured interval', async () => {
    const { hub, accounts, getMultipleAccountsInfo } = pollSetup({ pollMs: 2_000 });
    accounts.set(MINT, account({}));
    await subscribeAll(hub, [MINT]);
    await advance(10_000);
    expect(getMultipleAccountsInfo).toHaveBeenCalledTimes(6);
    hub.close();
  });

  it('pushes a report only when it changes', async () => {
    const { hub, accounts } = pollSetup();
    accounts.set(MINT, account({}));
    const reports: TokenSafetyReport[] = [];
    const [sub] = await subscribeAll(hub, [MINT], (report) => reports.push(report));
    expect(sub?.snapshot).toMatchObject({ mint: MINT, canTrade: true });

    await advance(SOLANA_SAFETY_POLL_DEFAULT_MS * 3);
    expect(reports).toEqual([]);

    accounts.set(MINT, account({ paused: true }));
    await advance(SOLANA_SAFETY_POLL_DEFAULT_MS);
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({ canTrade: false, blockReason: 'MINT_PAUSED_BY_ISSUER' });

    await advance(SOLANA_SAFETY_POLL_DEFAULT_MS * 2);
    expect(reports).toHaveLength(1);
    hub.close();
  });

  it('flips canTrade at the multiplier window boundary between reads', async () => {
    const { hub, accounts, getMultipleAccountsInfo } = pollSetup({ pollMs: 3_600_000 });
    accounts.set(MINT, account({ effectiveTs: EFFECTIVE_TS }));
    const reports: TokenSafetyReport[] = [];
    await subscribeAll(hub, [MINT], (report) => reports.push(report));

    await advance((3_600 - WINDOW) * 1000 - SAFETY_POLL_DEBOUNCE_MS);
    expect(reports.at(-1)).toMatchObject({ canTrade: false, inMultiplierTransitionWindow: true });
    expect(getMultipleAccountsInfo).toHaveBeenCalledTimes(1);
    hub.close();
  });

  it('backs off on RPC failure, keeps the last report, and resets on success', async () => {
    const { hub, accounts, getMultipleAccountsInfo, fail, logs } = pollSetup();
    accounts.set(MINT, account({}));
    const listener = vi.fn();
    await subscribeAll(hub, [MINT], listener);
    const callTimes: number[] = [];
    getMultipleAccountsInfo.mockImplementation(async (keys: PublicKey[]) => {
      callTimes.push(Date.now());
      if (failing) throw new Error('429 Too Many Requests');
      return keys.map((key) => accounts.get(key.toBase58()) ?? null);
    });
    let failing = true;
    fail(true);
    const start = Date.now();

    // Fails at +10 s, then waits 20 s, 40 s, 60 s, 60 s.
    await advance(200_000);
    expect(callTimes.map((time) => (time - start) / 1000)).toEqual([10, 30, 70, 130, 190]);
    expect(listener).not.toHaveBeenCalled();
    expect(logs.some((message) => message.includes('keeping its last report'))).toBe(true);

    // A new subscriber still gets the last known report without waiting for the backoff.
    const late = await hub.subscribe(MINT, () => undefined);
    expect(late.snapshot).toMatchObject({ mint: MINT, canTrade: true });

    failing = false;
    await advance(60_000); // the call at +250 s succeeds
    callTimes.length = 0;
    await advance(30_000);
    expect(callTimes).toHaveLength(3); // back to every 10 s
    hub.close();
  });

  it('stops its timer when the last subscriber leaves, and restarts on demand', async () => {
    const { hub, accounts, getMultipleAccountsInfo } = pollSetup();
    const other = mintOf(1);
    accounts.set(MINT, account({ effectiveTs: EFFECTIVE_TS }));
    accounts.set(other, account({}));
    const [a, b] = await subscribeAll(hub, [MINT, other]);

    a?.unsubscribe();
    await advance(SOLANA_SAFETY_POLL_DEFAULT_MS);
    expect(getMultipleAccountsInfo).toHaveBeenCalledTimes(2);
    expect(getMultipleAccountsInfo.mock.calls[1]?.[0]).toHaveLength(1);

    b?.unsubscribe();
    expect(vi.getTimerCount()).toBe(0);
    await advance(SOLANA_SAFETY_POLL_DEFAULT_MS * 10);
    expect(getMultipleAccountsInfo).toHaveBeenCalledTimes(2);

    const again = await subscribeAll(hub, [MINT]);
    expect(again[0]?.snapshot.mint).toBe(MINT);
    expect(getMultipleAccountsInfo).toHaveBeenCalledTimes(3);
    hub.close();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps the first-read errors of a single read and lets a later subscribe retry', async () => {
    const { hub, accounts, getMultipleAccountsInfo, fail } = pollSetup();
    const known = mintOf(1);
    accounts.set(known, account({}));

    const missing = hub.subscribe(MINT, () => undefined);
    const ok = hub.subscribe(known, () => undefined);
    const settled = Promise.allSettled([missing, ok]);
    await advance(SAFETY_POLL_DEBOUNCE_MS);
    const [missingResult, okResult] = await settled;
    expect(missingResult.status === 'rejected' && missingResult.reason).toBeInstanceOf(
      MintAccountNotFoundError,
    );
    expect(okResult.status).toBe('fulfilled');
    expect(getMultipleAccountsInfo).toHaveBeenCalledTimes(1);

    fail(true);
    const third = mintOf(2);
    const failed = hub.subscribe(third, () => undefined).catch((error: unknown) => error);
    await advance(SAFETY_POLL_MIN_GAP_MS);
    expect(await failed).toBeInstanceOf(UpstreamError);

    fail(false);
    accounts.set(MINT, account({}));
    const retried = hub.subscribe(MINT, () => undefined);
    await advance(20_000);
    expect((await retried).snapshot.mint).toBe(MINT);
    hub.close();
  });

  it('rejects an invalid mint before any RPC call', async () => {
    const { hub, getMultipleAccountsInfo } = pollSetup();
    await expect(hub.subscribe('not-a-mint', () => undefined)).rejects.toThrow();
    await advance(SOLANA_SAFETY_POLL_DEFAULT_MS);
    expect(getMultipleAccountsInfo).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('never starts batches less than the minimum gap apart, however subscribers arrive', async () => {
    const { hub, accounts, getMultipleAccountsInfo } = pollSetup();
    const mints = Array.from({ length: 20 }, (_, index) => mintOf(index));
    for (const mint of mints) accounts.set(mint, account({}));

    const callTimes: number[] = [];
    getMultipleAccountsInfo.mockImplementation(async (keys: PublicKey[]) => {
      callTimes.push(Date.now());
      return keys.map((key) => accounts.get(key.toBase58()) ?? null);
    });
    const pending = mints.map(async (mint, index) => {
      await new Promise((resolve) => setTimeout(resolve, index * 60));
      return hub.subscribe(mint, () => undefined);
    });
    await advance(5_000);
    await Promise.all(pending);
    const gaps = callTimes.slice(1).map((time, index) => time - (callTimes[index] ?? 0));
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(SAFETY_POLL_MIN_GAP_MS);
    expect(callTimes.length).toBeLessThanOrEqual(3);
    hub.close();
  });

  it('rejects subscribers still waiting for their first read when the hub closes', async () => {
    const { hub, accounts, getMultipleAccountsInfo } = pollSetup();
    accounts.set(MINT, account({}));
    const waiting = hub.subscribe(MINT, () => undefined);
    hub.close();
    await expect(waiting).rejects.toThrow('closed');
    await advance(SOLANA_SAFETY_POLL_DEFAULT_MS);
    expect(getMultipleAccountsInfo).not.toHaveBeenCalled();
    await expect(hub.subscribe(MINT, () => undefined)).rejects.toThrow('closed');
  });
});

describe('guardSubscribeRetries', () => {
  const MINTS = [7, 8, 9].map((byte) => new PublicKey(new Uint8Array(32).fill(byte)).toBase58());

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function runSubscribeHub(guard: boolean, ms: number) {
    const rpc = rateLimitedConnection(account({}));
    if (guard) expect(guardSubscribeRetries(rpc.connection, { log: () => undefined })).toBe(true);
    const hub = createSafetyHub({
      transport: 'subscribe',
      connection: rpc.connection,
      now: () => clock,
      log: () => undefined,
    });
    await Promise.all(MINTS.map((mint) => hub.subscribe(mint, () => undefined)));
    const before = rpc.wsCalls.mock.calls.length;
    await advance(ms);
    const sent = rpc.wsCalls.mock.calls.length - before;
    hub.close();
    return sent;
  }

  // Canary: if this starts failing, web3.js changed how it retries subscribes; re-check the guard.
  it('web3.js re-sends a failed accountSubscribe once per round trip without the guard', async () => {
    expect(await runSubscribeHub(false, 1_000)).toBeGreaterThan(500);
  });

  it('spaces out failed subscribe retries on a real web3.js Connection', async () => {
    // 3 mints over 2 minutes: backoff 1 s, 2 s, 4 s, ... shared by the three loops.
    const sent = await runSubscribeHub(true, 120_000);
    expect(sent).toBeLessThanOrEqual(3 * 8);
  });

  it('leaves other calls alone and is idempotent', async () => {
    const results: string[] = [];
    const ws = {
      call: vi.fn(async (method: string) => {
        results.push(method);
        if (method === 'accountSubscribe') throw new Error('-32007');
        return 1;
      }),
    };
    const connection = { _rpcWebSocket: ws };
    expect(guardSubscribeRetries(connection, { log: () => undefined })).toBe(true);
    const wrapped = ws.call;
    expect(guardSubscribeRetries(connection, { log: () => undefined })).toBe(true);
    expect(ws.call).toBe(wrapped);

    await expect(ws.call('accountUnsubscribe')).resolves.toBe(1);
    const failed = ws.call('accountSubscribe').catch((error: unknown) => error);
    let settled = false;
    void failed.then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(999);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await failed).toBeInstanceOf(Error);
    expect(results).toEqual(['accountUnsubscribe', 'accountSubscribe']);
  });

  it('changes nothing on a Connection without the expected internals', () => {
    const log = vi.fn();
    expect(guardSubscribeRetries({}, { log })).toBe(false);
    expect(log).toHaveBeenCalledOnce();
  });
});
