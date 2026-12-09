import { describe, expect, it, vi } from 'vitest';
import type { RedisClient } from './redis.js';
import { createRedisCache, createUpstashCache } from './redis.js';

function fakeRedis() {
  const store = new Map<string, string>();
  const client = {
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    set: vi.fn(async (key: string, value: string, _options: { ex: number }) => {
      store.set(key, value);
      return 'OK';
    }),
    del: vi.fn(async (...keys: string[]) => keys.filter((key) => store.delete(key)).length),
  } satisfies RedisClient;
  return { client, store };
}

describe('createRedisCache', () => {
  it('returns null for a missing key', async () => {
    const { client } = fakeRedis();
    expect(await createRedisCache(client).get('missing')).toBeNull();
    expect(client.get).toHaveBeenCalledWith('missing');
  });

  it('stores values as JSON with an EX TTL', async () => {
    const { client, store } = fakeRedis();
    const cache = createRedisCache(client);

    await cache.set('k', { a: 1 }, 60);

    expect(client.set).toHaveBeenCalledWith('k', '{"a":1}', { ex: 60 });
    expect(store.get('k')).toBe('{"a":1}');
  });

  it('round-trips values exactly, including strings that look like JSON', async () => {
    const { client } = fakeRedis();
    const cache = createRedisCache(client);

    await cache.set('obj', { nested: { list: [1, 'two'] } }, 60);
    await cache.set('numeric-string', '123', 60);
    await cache.set('bool-string', 'true', 60);
    await cache.set('number', 123, 60);

    expect(await cache.get('obj')).toEqual({ nested: { list: [1, 'two'] } });
    expect(await cache.get('numeric-string')).toBe('123');
    expect(await cache.get('bool-string')).toBe('true');
    expect(await cache.get('number')).toBe(123);
  });

  it('rounds a fractional TTL up to whole seconds', async () => {
    const { client } = fakeRedis();
    await createRedisCache(client).set('k', 1, 0.5);
    expect(client.set).toHaveBeenCalledWith('k', '1', { ex: 1 });
  });

  it.each([0, -5, Number.NaN])('rejects TTL %s without calling Redis', async (ttl) => {
    const { client } = fakeRedis();
    await expect(createRedisCache(client).set('k', 1, ttl)).rejects.toThrow(RangeError);
    expect(client.set).not.toHaveBeenCalled();
  });

  it('rejects values that are not JSON-serializable without calling Redis', async () => {
    const { client } = fakeRedis();
    await expect(createRedisCache(client).set('k', 1n, 60)).rejects.toThrow(TypeError);
    expect(client.set).not.toHaveBeenCalled();
  });

  it('deletes several keys in one call', async () => {
    const { client, store } = fakeRedis();
    const cache = createRedisCache(client);
    await cache.set('a', 1, 60);
    await cache.set('b', 2, 60);

    await cache.del('a', 'b');

    expect(client.del).toHaveBeenCalledTimes(1);
    expect(client.del).toHaveBeenCalledWith('a', 'b');
    expect(store.size).toBe(0);
  });

  it('does not call Redis when deleting no keys', async () => {
    const { client } = fakeRedis();
    await createRedisCache(client).del();
    expect(client.del).not.toHaveBeenCalled();
  });

  it('fails clearly when the client auto-deserializes values', async () => {
    const client: RedisClient = {
      get: async () => ({ a: 1 }),
      set: async () => 'OK',
      del: async () => 0,
    };
    await expect(createRedisCache(client).get('k')).rejects.toThrow(TypeError);
  });
});

describe('createUpstashCache', () => {
  it('builds a cache without making a network request', () => {
    const cache = createUpstashCache({ url: 'https://example.upstash.io', token: 'test-token' });
    expect(typeof cache.get).toBe('function');
    expect(typeof cache.set).toBe('function');
    expect(typeof cache.del).toBe('function');
  });
});
