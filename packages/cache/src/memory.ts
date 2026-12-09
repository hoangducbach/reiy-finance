import { assertValidTtl, serializeValue } from './ttl.js';
import type { Cache } from './types.js';

export interface MemoryCacheOptions {
  /** Clock in milliseconds. Defaults to `Date.now`; inject a fake in tests. */
  now?: () => number;
}

interface Entry {
  json: string;
  expiresAt: number;
}

/** Remove expired entries after this many writes, so unread keys do not pile up. */
const SWEEP_EVERY_WRITES = 100;

/**
 * In-process cache for local development and tests. Values are stored as
 * JSON, like Redis, so callers get a fresh copy and non-JSON values fail early.
 */
export function createMemoryCache(options: MemoryCacheOptions = {}): Cache {
  const now = options.now ?? Date.now;
  const entries = new Map<string, Entry>();
  let writesSinceSweep = 0;

  const isExpired = (entry: Entry, at: number) => at >= entry.expiresAt;

  const sweep = () => {
    const at = now();
    for (const [key, entry] of entries) {
      if (isExpired(entry, at)) entries.delete(key);
    }
  };

  return {
    async get<T>(key: string): Promise<T | null> {
      const entry = entries.get(key);
      if (!entry) return null;
      if (isExpired(entry, now())) {
        entries.delete(key);
        return null;
      }
      return JSON.parse(entry.json) as T;
    },

    async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
      assertValidTtl(ttlSeconds);
      const json = serializeValue(value);
      entries.set(key, { json, expiresAt: now() + ttlSeconds * 1000 });
      writesSinceSweep += 1;
      if (writesSinceSweep >= SWEEP_EVERY_WRITES) {
        writesSinceSweep = 0;
        sweep();
      }
    },

    async del(...keys: string[]): Promise<void> {
      for (const key of keys) entries.delete(key);
    },
  };
}
