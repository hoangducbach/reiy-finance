import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { fetchGlobeDots, GLOBE_DOTS_URL, parseGlobeDots } from './dots';

function encode(pairs: Array<[number, number]>, scale = 10): string {
  const buffer = Buffer.alloc(pairs.length * 4);
  pairs.forEach(([lat, lng], i) => {
    buffer.writeInt16LE(Math.round(lat * scale), i * 4);
    buffer.writeInt16LE(Math.round(lng * scale), i * 4 + 2);
  });
  return buffer.toString('base64');
}

function file(pairs: Array<[number, number]>, overrides: Record<string, unknown> = {}) {
  return { version: 1, scale: 10, count: pairs.length, points: encode(pairs), ...overrides };
}

describe('parseGlobeDots', () => {
  it('decodes interleaved latitude and longitude', () => {
    const dots = parseGlobeDots(
      file([
        [37.4, -122.1],
        [-33.9, 151.2],
      ]),
    );
    expect(dots.count).toBe(2);
    expect(Array.from(dots.latLng).map((v) => Math.round(v * 10) / 10)).toEqual([
      37.4, -122.1, -33.9, 151.2,
    ]);
  });

  it.each([
    ['not an object', null],
    ['an unknown version', file([[0, 0]], { version: 2 })],
    ['a bad scale', file([[0, 0]], { scale: 0 })],
    ['no points', file([[0, 0]], { points: 42 })],
    ['a count mismatch', file([[0, 0]], { count: 3 })],
    ['truncated points', file([[0, 0]], { points: Buffer.from([1, 2, 3]).toString('base64') })],
    ['out-of-range values', { ...file([[0, 0]]), points: encode([[95, 0]]) }],
  ])('rejects %s', (_label, json) => {
    expect(() => parseGlobeDots(json)).toThrow(TypeError);
  });

  it('reads the committed dots file', () => {
    const json = JSON.parse(
      readFileSync(new URL('../../../public/data/globe-dots.json', import.meta.url), 'utf8'),
    ) as unknown;
    const dots = parseGlobeDots(json);
    // Land is about 29% of the sphere: a sanity check on the sampling, not an exact count.
    expect(dots.count).toBeGreaterThan(4000);
    expect(dots.count).toBeLessThan(10_000);
  });
});

describe('fetchGlobeDots', () => {
  it('reads the static file from our origin', async () => {
    const fetchMock = vi.fn(async () => Response.json(file([[10, 20]])));
    const dots = await fetchGlobeDots({ fetch: fetchMock as unknown as typeof fetch });
    expect(fetchMock).toHaveBeenCalledWith(GLOBE_DOTS_URL, { signal: undefined });
    expect(dots.count).toBe(1);
  });

  it('fails on an HTTP error', async () => {
    const fetchMock = vi.fn(async () => new Response('nope', { status: 404 }));
    await expect(fetchGlobeDots({ fetch: fetchMock as unknown as typeof fetch })).rejects.toThrow(
      'HTTP 404',
    );
  });
});
