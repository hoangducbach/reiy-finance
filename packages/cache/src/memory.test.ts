import { describe, expect, it, vi } from 'vitest';
import { createMemoryCache } from './memory.js';
import { getOrSet } from './types.js';

function fakeClock(start = 1_000_000) {
  let current = start;
  return {
    now: () => current,
    advance: (ms: number) => {
      current += ms;
    },
  };
}

describe('createMemoryCache', () => {
  it('returns null for a missing key', async () => {
    const cache = createMemoryCache();
    expect(await cache.get('missing')).toBeNull();
  });

  it('stores and returns JSON values', async () => {
    const cache = createMemoryCache();
    await cache.set('obj', { a: 1, b: ['x', null] }, 60);
    await cache.set('str', '123', 60);
    await cache.set('zero', 0, 60);
    await cache.set('false', false, 60);

    expect(await cache.get('obj')).toEqual({ a: 1, b: ['x', null] });
    expect(await cache.get('str')).toBe('123');
    expect(await cache.get('zero')).toBe(0);
    expect(await cache.get('false')).toBe(false);
  });

  it('returns a copy so callers cannot mutate the cached value', async () => {
    const cache = createMemoryCache();
    const value = { n: 1 };
    await cache.set('k', value, 60);
    value.n = 2;
    const first = await cache.get<{ n: number }>('k');
    first!.n = 3;
    expect(await cache.get('k')).toEqual({ n: 1 });
  });

  it('expires entries after the TTL', async () => {
    const clock = fakeClock();
    const cache = createMemoryCache({ now: clock.now });
    await cache.set('k', 'v', 60);

    clock.advance(59_999);
    expect(await cache.get('k')).toBe('v');

    clock.advance(1);
    expect(await cache.get('k')).toBeNull();
  });

  it('resets the TTL when a key is overwritten', async () => {
    const clock = fakeClock();
    const cache = createMemoryCache({ now: clock.now });
    await cache.set('k', 'old', 10);
    clock.advance(9_000);
    await cache.set('k', 'new', 10);
    clock.advance(9_000);
    expect(await cache.get('k')).toBe('new');
  });

  it('deletes several keys and ignores unknown ones', async () => {
    const cache = createMemoryCache();
    await cache.set('a', 1, 60);
    await cache.set('b', 2, 60);
    await cache.set('c', 3, 60);

    await cache.del('a', 'b', 'unknown');
    await cache.del();

    expect(await cache.get('a')).toBeNull();
    expect(await cache.get('b')).toBeNull();
    expect(await cache.get('c')).toBe(3);
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])('rejects TTL %s', async (ttl) => {
    const cache = createMemoryCache();
    await expect(cache.set('k', 'v', ttl)).rejects.toThrow(RangeError);
  });

  it('rejects values that are not JSON-serializable', async () => {
    const cache = createMemoryCache();
    await expect(cache.set('k', undefined, 60)).rejects.toThrow(TypeError);
    await expect(cache.set('k', 1n, 60)).rejects.toThrow(TypeError);
  });
});

describe('getOrSet with the memory cache', () => {
  it('loads and stores on a miss, then serves hits from the cache', async () => {
    const clock = fakeClock();
    const cache = createMemoryCache({ now: clock.now });
    const load = vi.fn(async () => ({ price: 42 }));

    expect(await getOrSet(cache, 'k', 30, load)).toEqual({ price: 42 });
    expect(await getOrSet(cache, 'k', 30, load)).toEqual({ price: 42 });
    expect(load).toHaveBeenCalledTimes(1);

    clock.advance(30_000);
    expect(await getOrSet(cache, 'k', 30, load)).toEqual({ price: 42 });
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('does not cache when the loader throws', async () => {
    const cache = createMemoryCache();
    const failing = vi.fn(async () => {
      throw new Error('upstream down');
    });

    await expect(getOrSet(cache, 'k', 30, failing)).rejects.toThrow('upstream down');
    expect(await cache.get('k')).toBeNull();
  });
});
