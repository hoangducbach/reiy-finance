import type { TokenSafetyReport } from '@reiy/core';
import { MintAccountNotFoundError } from '@reiy/solana';
import { PublicKey } from '@solana/web3.js';
import type { AccountInfo } from '@solana/web3.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSafetyHub, safetyBoundaries } from '@/server/streams/safety';
import type { SafetyConnection } from '@/server/streams/safety';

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

describe('createSafetyHub', () => {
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
    const hub = createSafetyHub({ connection, now: () => clock, maxConcurrentOpens: 1 });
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
