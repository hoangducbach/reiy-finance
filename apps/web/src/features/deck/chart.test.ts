import { describe, expect, it } from 'vitest';
import { sparkGeometry, toPricePoints, withLivePoint } from './chart';

describe('toPricePoints', () => {
  it('keeps finite pairs sorted by time', () => {
    expect(
      toPricePoints([
        [3, 2],
        [1, Number.NaN],
        [2, 1],
      ]),
    ).toEqual([
      { t: 2, v: 1 },
      { t: 3, v: 2 },
    ]);
    expect(toPricePoints(undefined)).toEqual([]);
  });
});

describe('withLivePoint', () => {
  it('appends the live price when it is newer than the history', () => {
    const history = [
      { t: 1, v: 10 },
      { t: 2, v: 11 },
    ];
    expect(withLivePoint(history, 12, 13, 5).at(-1)).toEqual({ t: 5, v: 12 });
    expect(withLivePoint(history, 12, 13, 2)).toHaveLength(2);
  });

  it('falls back to a two-point line from the close to the live price', () => {
    expect(withLivePoint([], 99, 100, 10)).toEqual([
      { t: 9, v: 100 },
      { t: 10, v: 99 },
    ]);
    expect(withLivePoint([], null, 100, 10)).toEqual([]);
  });
});

describe('sparkGeometry', () => {
  it('fits the line and keeps the reference inside the box', () => {
    const geometry = sparkGeometry(
      [
        { t: 0, v: 10 },
        { t: 10, v: 12 },
      ],
      14,
      100,
      50,
      5,
    );
    expect(geometry?.line).toBe('M0 45 L100 25');
    expect(geometry?.referenceY).toBe(5);
    expect(geometry?.last).toEqual({ x: 100, y: 25 });
    expect(geometry?.area.endsWith('L100 50 L0 50 Z')).toBe(true);
  });

  it('needs two points and survives a flat line', () => {
    expect(sparkGeometry([{ t: 0, v: 1 }], null, 100, 50)).toBeNull();
    const flat = sparkGeometry(
      [
        { t: 0, v: 5 },
        { t: 1, v: 5 },
      ],
      null,
      100,
      50,
      0,
    );
    expect(flat?.line).toBe('M0 25 L100 25');
    expect(flat?.referenceY).toBeNull();
  });
});
