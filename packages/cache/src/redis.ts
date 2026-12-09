import { Redis } from '@upstash/redis';
import { assertValidTtl, serializeValue } from './ttl.js';
import type { Cache } from './types.js';

/**
 * The Redis commands the cache needs. `@upstash/redis` `Redis` satisfies it;
 * tests pass a fake. The client must return stored strings unchanged
 * (Upstash: `automaticDeserialization: false`).
 */
export interface RedisClient {
  get(key: string): Promise<unknown>;
  set(key: string, value: string, options: { ex: number }): Promise<unknown>;
  del(...keys: string[]): Promise<unknown>;
}

/**
 * Cache backed by a Redis client. Values are stored as JSON strings and
 * parsed on read, so they round-trip exactly (a cached string such as "123"
 * stays a string).
 */
export function createRedisCache(client: RedisClient): Cache {
  return {
    async get<T>(key: string): Promise<T | null> {
      const raw = await client.get(key);
      if (raw === null || raw === undefined) return null;
      if (typeof raw !== 'string') {
        throw new TypeError(
          'Redis client returned a non-string value; disable auto-deserialization',
        );
      }
      return JSON.parse(raw) as T;
    },

    async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
      assertValidTtl(ttlSeconds);
      // Redis EX takes whole seconds; round up so an entry never expires early.
      await client.set(key, serializeValue(value), { ex: Math.ceil(ttlSeconds) });
    },

    async del(...keys: string[]): Promise<void> {
      if (keys.length === 0) return;
      await client.del(...keys);
    },
  };
}

export interface UpstashCacheOptions {
  url: string;
  token: string;
}

/** Cache backed by Upstash Redis over REST. */
export function createUpstashCache({ url, token }: UpstashCacheOptions): Cache {
  // We serialize JSON ourselves; Upstash's automatic deserialization would turn
  // cached strings that look like JSON (e.g. "123") into other types.
  const client = new Redis({ url, token, automaticDeserialization: false });
  return createRedisCache(client);
}
