import { describe, expect, it } from 'vitest';
import {
  encodeDots,
  fibonacciSphere,
  landPoints,
  pointInPolygon,
  SCALE,
  type Polygon,
  unwrapRing,
} from './build-globe-dots.ts';

const SQUARE: Polygon = [
  [
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10],
    [0, 0],
  ],
  [
    [4, 4],
    [6, 4],
    [6, 6],
    [4, 6],
    [4, 4],
  ],
];

describe('fibonacciSphere', () => {
  it('spreads points over every latitude band and longitude', () => {
    const points = fibonacciSphere(2000);
    expect(points).toHaveLength(2000);
    for (const [lat, lng] of points) {
      expect(lat).toBeGreaterThanOrEqual(-90);
      expect(lat).toBeLessThanOrEqual(90);
      expect(lng).toBeGreaterThan(-180);
      expect(lng).toBeLessThanOrEqual(180);
    }
    // Equal-area sampling: the northern hemisphere holds half of the points.
    const north = points.filter(([lat]) => lat > 0).length;
    expect(north).toBe(1000);
  });
});

describe('pointInPolygon', () => {
  it('keeps points inside the outer ring and drops points in a hole', () => {
    expect(pointInPolygon(2, 2, SQUARE)).toBe(true);
    expect(pointInPolygon(5, 5, SQUARE)).toBe(false);
    expect(pointInPolygon(11, 5, SQUARE)).toBe(false);
  });

  it('keeps a ring across the antimeridian local instead of filling a band of ocean', () => {
    const fiji: Polygon = [
      [
        [178, -16],
        [180, -16],
        [-180, -16],
        [-179, -16.5],
        [-180, -17],
        [180, -17],
        [178, -17],
        [178, -16],
      ],
    ];
    const kept = landPoints(
      [
        [-16.5, 179],
        [-16.5, -179.5],
        [-16.5, -10],
        [-16.5, 100],
      ],
      [fiji],
    );
    expect(kept).toEqual([
      [-16.5, 179],
      [-16.5, -179.5],
    ]);
  });

  it('closes a ring around a pole along that pole', () => {
    const ring = unwrapRing([
      [-180, -70],
      [-60, -65],
      [60, -70],
      [180, -70],
    ]);
    expect(ring.at(-3)?.[1]).toBe(-90);
    const antarctica: Polygon = [[...ring]];
    expect(
      landPoints(
        [
          [-80, 0],
          [-50, 0],
        ],
        [antarctica],
      ),
    ).toEqual([[-80, 0]]);
  });

  it('filters samples to land', () => {
    expect(
      landPoints(
        [
          [2, 2],
          [5, 5],
          [-20, 30],
        ],
        [SQUARE],
      ),
    ).toEqual([[2, 2]]);
  });
});

describe('encodeDots', () => {
  it('writes little-endian int16 tenths of a degree', () => {
    const bytes = Buffer.from(encodeDots([[37.37, -121.96]]), 'base64');
    expect(bytes.readInt16LE(0)).toBe(Math.round(37.37 * SCALE));
    expect(bytes.readInt16LE(2)).toBe(Math.round(-121.96 * SCALE));
  });
});
