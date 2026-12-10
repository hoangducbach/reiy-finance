/**
 * Land dots of the globe, built at build time by `scripts/build-globe-dots.ts` from Natural Earth
 * (world-atlas) and served as a static file from our own origin.
 */
export const GLOBE_DOTS_URL = '/data/globe-dots.json';
const FORMAT_VERSION = 1;

export interface GlobeDots {
  /** Interleaved latitude and longitude in degrees: `[lat0, lng0, lat1, lng1, ...]`. */
  latLng: Float32Array;
  count: number;
}

/**
 * Decodes the dots file: base64 of little-endian int16 pairs in `1 / scale` degrees. Throws on
 * any other shape, so a broken file shows the list instead of a garbled globe.
 */
export function parseGlobeDots(json: unknown): GlobeDots {
  if (typeof json !== 'object' || json === null) throw new TypeError('Globe dots: not an object');
  const { version, scale, count, points } = json as Record<string, unknown>;
  if (version !== FORMAT_VERSION) throw new TypeError('Globe dots: unknown version');
  if (typeof scale !== 'number' || !(scale > 0)) throw new TypeError('Globe dots: bad scale');
  if (typeof points !== 'string') throw new TypeError('Globe dots: missing points');

  const bytes = decodeBase64(points);
  if (bytes.length % 4 !== 0) throw new TypeError('Globe dots: truncated points');
  const total = bytes.length / 4;
  if (count !== total) throw new TypeError('Globe dots: count mismatch');

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const latLng = new Float32Array(total * 2);
  for (let i = 0; i < total; i += 1) {
    const lat = view.getInt16(i * 4, true) / scale;
    const lng = view.getInt16(i * 4 + 2, true) / scale;
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) throw new TypeError('Globe dots: out of range');
    latLng[i * 2] = lat;
    latLng[i * 2 + 1] = lng;
  }
  return { latLng, count: total };
}

export async function fetchGlobeDots(
  init: { signal?: AbortSignal; fetch?: typeof fetch } = {},
): Promise<GlobeDots> {
  const { fetch: fetchImpl = globalThis.fetch, signal } = init;
  const response = await fetchImpl(GLOBE_DOTS_URL, { signal });
  if (!response.ok) throw new Error(`Globe dots: HTTP ${response.status}`);
  return parseGlobeDots(await response.json());
}

function decodeBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
