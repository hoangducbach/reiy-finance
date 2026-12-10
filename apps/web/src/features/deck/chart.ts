/** A price point: epoch milliseconds and USD. */
export interface PricePoint {
  t: number;
  v: number;
}

export interface SparkGeometry {
  /** SVG path of the price line. */
  line: string;
  /** The same line closed down to the bottom edge, for the soft fill. */
  area: string;
  /** Y of the reference line, or null without a reference. */
  referenceY: number | null;
  /** The last point, where the live dot sits. */
  last: { x: number; y: number };
  first: PricePoint;
  end: PricePoint;
}

/** Keeps finite `[t, v]` pairs, sorted by time. */
export function toPricePoints(raw: readonly (readonly number[])[] | undefined): PricePoint[] {
  if (!raw) return [];
  return raw
    .filter((pair) => Number.isFinite(pair[0]) && Number.isFinite(pair[1]))
    .map((pair) => ({ t: pair[0] as number, v: pair[1] as number }))
    .sort((a, b) => a.t - b.t);
}

/**
 * The line to draw: the history, then the live price as the newest point (when it is newer). With
 * no history it falls back to a two-point line from the reference to the live price, so the stage
 * still shows where the token stands against the close.
 */
export function withLivePoint(
  history: readonly PricePoint[],
  live: number | null,
  reference: number | null,
  now: number,
): PricePoint[] {
  const points = [...history];
  if (live !== null && Number.isFinite(live)) {
    const lastT = points.at(-1)?.t ?? -Infinity;
    if (now > lastT) points.push({ t: now, v: live });
  }
  if (points.length < 2 && reference !== null && live !== null) {
    return [
      { t: now - 1, v: reference },
      { t: now, v: live },
    ];
  }
  return points;
}

/**
 * Line, fill and reference geometry in a `width` × `height` box. The y range always holds the
 * reference, with `pad` px kept free above and below for the glow.
 */
export function sparkGeometry(
  points: readonly PricePoint[],
  reference: number | null,
  width: number,
  height: number,
  pad = 12,
): SparkGeometry | null {
  if (points.length < 2) return null;
  const first = points[0] as PricePoint;
  const end = points.at(-1) as PricePoint;
  const values = points.map((point) => point.v);
  if (reference !== null) values.push(reference);
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (max === min) {
    min -= 1;
    max += 1;
  }
  const t0 = first.t;
  const span = Math.max(end.t - t0, 1);
  const x = (t: number) => round(((t - t0) / span) * width);
  const y = (v: number) => round(pad + (1 - (v - min) / (max - min)) * (height - 2 * pad));

  const coords = points.map((point) => [x(point.t), y(point.v)] as const);
  const line = coords.map(([px, py], i) => `${i === 0 ? 'M' : 'L'}${px} ${py}`).join(' ');
  const area = `${line} L${width} ${height} L0 ${height} Z`;
  const lastCoord = coords.at(-1) as readonly [number, number];
  return {
    line,
    area,
    referenceY: reference !== null ? y(reference) : null,
    last: { x: lastCoord[0], y: lastCoord[1] },
    first,
    end,
  };
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}
