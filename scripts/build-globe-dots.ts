/**
 * Builds the land dots of the Globe mode (apps/web/src/features/globe) from Natural Earth land
 * polygons (world-atlas 2.x `land-110m.json`, TopoJSON; Natural Earth is public domain, world-atlas
 * is ISC). Run it again only when the sampling below changes:
 *
 *   node scripts/build-globe-dots.ts
 *
 * It samples a Fibonacci sphere (near-uniform spacing, no pole clumping), keeps the points inside
 * a land polygon and writes apps/web/public/data/globe-dots.json: latitude and longitude in tenths
 * of a degree as little-endian int16 pairs, base64-encoded. A base64 string keeps the file small
 * (about 37 KB) and leaves Prettier nothing to reflow. Nothing is fetched at runtime.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { feature } from 'topojson-client';
import type { Topology } from 'topojson-specification';

/** About 1.3° between neighbours: dense enough for coastlines, light enough for one draw call. */
export const SAMPLE_COUNT = 24_000;
/** Tenths of a degree: 11 km at the equator, far below the dot spacing. */
export const SCALE = 10;
export const DOTS_FORMAT_VERSION = 1;

export type Ring = ReadonlyArray<readonly [number, number]>;
/** Outer ring first, then holes, in [lng, lat] degrees (GeoJSON order). */
export type Polygon = readonly Ring[];

interface IndexedPolygon {
  rings: Polygon;
  minLng: number;
  maxLng: number;
  minLat: number;
  maxLat: number;
}

/** Points of a Fibonacci (golden-angle) sphere as [lat, lng] degrees. */
export function fibonacciSphere(count: number): Array<[number, number]> {
  const golden = Math.PI * (3 - Math.sqrt(5));
  const points: Array<[number, number]> = [];
  for (let i = 0; i < count; i += 1) {
    const y = 1 - ((i + 0.5) / count) * 2;
    const lat = (Math.asin(y) * 180) / Math.PI;
    const lng = wrapLng(((i * golden) % (2 * Math.PI)) * (180 / Math.PI));
    points.push([lat, lng]);
  }
  return points;
}

function wrapLng(lng: number): number {
  const wrapped = ((((lng + 180) % 360) + 360) % 360) - 180;
  return wrapped === -180 ? 180 : wrapped;
}

/** Even-odd ray casting in the lng/lat plane. */
export function pointInRing(lng: number, lat: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const a = ring[i];
    const b = ring[j];
    if (!a || !b) continue;
    const [xi, yi] = a;
    const [xj, yj] = b;
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * Makes a ring planar. Natural Earth rings that cross the antimeridian jump from +180 to -180
 * (Fiji, Chukotka); a planar test would read that jump as an edge across the whole map and fill
 * a band of ocean with dots. Unwrapping keeps every edge short; a ring that still ends a full turn
 * from where it started goes around a pole (Antarctica), so it is closed along that pole.
 */
export function unwrapRing(ring: Ring): Ring {
  const first = ring[0];
  if (!first) return [];
  const out: Array<[number, number]> = [[first[0], first[1]]];
  let offset = 0;
  let latSum = first[1];
  for (let i = 1; i < ring.length; i += 1) {
    const point = ring[i];
    const prev = out[i - 1];
    if (!point || !prev) continue;
    let x = point[0] + offset;
    if (x - prev[0] > 180) {
      offset -= 360;
      x -= 360;
    } else if (x - prev[0] < -180) {
      offset += 360;
      x += 360;
    }
    out.push([x, point[1]]);
    latSum += point[1];
  }
  const last = out[out.length - 1] ?? first;
  if (Math.abs(last[0] - first[0]) > 180) {
    const pole = latSum < 0 ? -90 : 90;
    out.push([last[0], pole], [first[0], pole], [first[0], first[1]]);
  }
  return out;
}

export function pointInPolygon(lng: number, lat: number, polygon: Polygon): boolean {
  const [outer, ...holes] = polygon;
  if (!outer || !pointInRing(lng, lat, outer)) return false;
  return !holes.some((hole) => pointInRing(lng, lat, hole));
}

function indexPolygons(polygons: readonly Polygon[]): IndexedPolygon[] {
  return polygons.map((polygon) => {
    const rings = polygon.map(unwrapRing);
    let minLng = Infinity;
    let maxLng = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;
    for (const [lng, lat] of rings[0] ?? []) {
      minLng = Math.min(minLng, lng);
      maxLng = Math.max(maxLng, lng);
      minLat = Math.min(minLat, lat);
      maxLat = Math.max(maxLat, lat);
    }
    return { rings, minLng, maxLng, minLat, maxLat };
  });
}

/** Unwrapped rings can run past ±180, so each sample is also tried one turn east and west. */
function inIndexed(lat: number, lng: number, p: IndexedPolygon): boolean {
  if (lat < p.minLat || lat > p.maxLat) return false;
  return [lng, lng + 360, lng - 360].some(
    (x) => x >= p.minLng && x <= p.maxLng && pointInPolygon(x, lat, p.rings),
  );
}

/** The [lat, lng] samples that fall on land. */
export function landPoints(
  samples: ReadonlyArray<readonly [number, number]>,
  polygons: readonly Polygon[],
): Array<[number, number]> {
  const indexed = indexPolygons(polygons);
  return samples
    .filter(([lat, lng]) => indexed.some((p) => inIndexed(lat, lng, p)))
    .map(([lat, lng]) => [lat, lng]);
}

/** Quantizes [lat, lng] pairs to int16 tenths of a degree, little-endian, as base64. */
export function encodeDots(points: ReadonlyArray<readonly [number, number]>): string {
  const bytes = new ArrayBuffer(points.length * 4);
  const view = new DataView(bytes);
  points.forEach(([lat, lng], i) => {
    view.setInt16(i * 4, Math.round(lat * SCALE), true);
    view.setInt16(i * 4 + 2, Math.round(lng * SCALE), true);
  });
  return Buffer.from(bytes).toString('base64');
}

/** Land polygons of a world-atlas topology, flattened from its Polygon/MultiPolygon features. */
export function topologyPolygons(topology: Topology, objectName = 'land'): Polygon[] {
  const object = topology.objects[objectName];
  if (!object) throw new Error(`The topology has no "${objectName}" object.`);
  const geo = feature(topology, object);
  const features = 'features' in geo ? geo.features : [geo];
  const polygons: Polygon[] = [];
  for (const item of features) {
    const geometry = item.geometry;
    if (geometry.type === 'Polygon') {
      polygons.push(geometry.coordinates as unknown as Polygon);
    } else if (geometry.type === 'MultiPolygon') {
      for (const polygon of geometry.coordinates) polygons.push(polygon as unknown as Polygon);
    }
  }
  return polygons;
}

async function main(): Promise<void> {
  const require = createRequire(import.meta.url);
  const atlasPath = require.resolve('world-atlas/land-110m.json');
  const atlasPackage = JSON.parse(
    await readFile(resolve(dirname(atlasPath), 'package.json'), 'utf8'),
  ) as { version: string };
  const topology = JSON.parse(await readFile(atlasPath, 'utf8')) as Topology;

  const points = landPoints(fibonacciSphere(SAMPLE_COUNT), topologyPolygons(topology));
  const output = {
    version: DOTS_FORMAT_VERSION,
    source: `Natural Earth 1:110m land via world-atlas ${atlasPackage.version} (public domain; ISC)`,
    samples: SAMPLE_COUNT,
    scale: SCALE,
    count: points.length,
    points: encodeDots(points),
  };

  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const target = resolve(root, 'apps/web/public/data/globe-dots.json');
  await writeFile(target, `${JSON.stringify(output, null, 2)}\n`);
  console.log(`Wrote ${points.length} land dots to ${target}`);
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(resolve(entry)).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
