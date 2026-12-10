/**
 * Sphere math for the globe, kept free of three so it can be tested and reused by the 2D map.
 *
 * Convention: a unit sphere with latitude 0, longitude 0 facing the camera (+z), north up (+y)
 * and east to the right (+x). The globe group turns by `pitch` around x after `yaw` around y
 * (three's default `XYZ` Euler order), so `orientationFor` brings any point to the front.
 */
export type Vec3 = [number, number, number];

const DEG = Math.PI / 180;

/** Highest tilt the user can drag to, so the poles never flip the globe over. */
export const MAX_PITCH = 1.1;

export function latLngToVec3(lat: number, lng: number, radius = 1): Vec3 {
  const phi = lat * DEG;
  const lambda = lng * DEG;
  return [
    radius * Math.cos(phi) * Math.sin(lambda),
    radius * Math.sin(phi),
    radius * Math.cos(phi) * Math.cos(lambda),
  ];
}

export interface Orientation {
  yaw: number;
  pitch: number;
}

/** The globe rotation that puts `lat, lng` at the centre of the view. */
export function orientationFor(lat: number, lng: number): Orientation {
  return { yaw: -lng * DEG, pitch: clampPitch(lat * DEG) };
}

export function clampPitch(pitch: number): number {
  return Math.max(-MAX_PITCH, Math.min(MAX_PITCH, pitch));
}

/** `to` shifted by whole turns so it is the nearest equivalent angle to `from`. */
export function nearestAngle(from: number, to: number): number {
  const turn = 2 * Math.PI;
  return from + ((((to - from) % turn) + turn + Math.PI) % turn) - Math.PI;
}

/** Rotates a point by the globe orientation (yaw around y, then pitch around x). */
export function rotate([x, y, z]: Vec3, { yaw, pitch }: Orientation): Vec3 {
  const x1 = x * Math.cos(yaw) + z * Math.sin(yaw);
  const z1 = -x * Math.sin(yaw) + z * Math.cos(yaw);
  return [
    x1,
    y * Math.cos(pitch) - z1 * Math.sin(pitch),
    y * Math.sin(pitch) + z1 * Math.cos(pitch),
  ];
}

/**
 * Points along the great circle from `a` to `b` (unit vectors), lifted off the surface by up to
 * `lift` at the middle so arcs float over the land dots. `segments + 1` points.
 */
export function greatCircleArc(a: Vec3, b: Vec3, segments: number, lift: number): Vec3[] {
  const dot = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
  const omega = Math.acos(dot);
  const sinOmega = Math.sin(omega);
  const points: Vec3[] = [];
  for (let i = 0; i <= segments; i += 1) {
    const t = i / segments;
    // Slerp; identical points degrade to a straight copy.
    const wa = sinOmega < 1e-6 ? 1 - t : Math.sin((1 - t) * omega) / sinOmega;
    const wb = sinOmega < 1e-6 ? t : Math.sin(t * omega) / sinOmega;
    const height = 1 + lift * Math.sin(Math.PI * t) * Math.min(1, omega / 1.2);
    points.push([
      (a[0] * wa + b[0] * wb) * height,
      (a[1] * wa + b[1] * wb) * height,
      (a[2] * wa + b[2] * wb) * height,
    ]);
  }
  return points;
}

/** Equirectangular projection for the 2D fallback map: `[0, width] × [0, height]`. */
export function equirectangular(lat: number, lng: number, width: number, height: number) {
  return { x: ((lng + 180) / 360) * width, y: ((90 - lat) / 180) * height };
}
