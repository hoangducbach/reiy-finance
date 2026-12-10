import { clampPitch, nearestAngle, orientationFor, type Orientation } from './geo';

/**
 * The globe's rotation model, pure so it can be tested without WebGL: drag, damped inertia, a
 * slow idle turn, and an eased turn to a selected pin. With `animate` false (reduced motion)
 * there is no idle turn and no inertia, and focusing a pin jumps there at once.
 */
export interface GlobeMotion extends Orientation {
  /** Inertia in radians per second, after a drag. */
  velocity: Orientation;
  /** Where an eased turn is heading, or null. */
  target: Orientation | null;
  dragging: boolean;
  /** True after the first drag, click or selection: the idle turn stops for good. */
  interacted: boolean;
  /** A pin is hovered or its card is open: the idle turn pauses so the card stays put. */
  hovering: boolean;
}

/** One turn in about two minutes: alive, never busy. */
export const AUTO_ROTATE_SPEED = 0.05;
const INERTIA_DECAY = 3.5;
const FOCUS_EASE = 4.5;
const SETTLED = 1e-3;

/** The opening view: North America and Europe, the arcs' home. */
export const INITIAL_VIEW: Orientation = orientationFor(28, -48);

export function initialMotion(view: Orientation = INITIAL_VIEW): GlobeMotion {
  return {
    ...view,
    velocity: { yaw: 0, pitch: 0 },
    target: null,
    dragging: false,
    interacted: false,
    hovering: false,
  };
}

export function stepGlobe(state: GlobeMotion, dt: number, animate: boolean): GlobeMotion {
  if (state.dragging) return state;

  if (state.target) {
    const t = animate ? 1 - Math.exp(-FOCUS_EASE * dt) : 1;
    const yaw = state.yaw + (state.target.yaw - state.yaw) * t;
    const pitch = state.pitch + (state.target.pitch - state.pitch) * t;
    const done =
      Math.abs(state.target.yaw - yaw) < SETTLED && Math.abs(state.target.pitch - pitch) < SETTLED;
    return done
      ? { ...state, ...state.target, target: null }
      : { ...state, yaw, pitch, velocity: { yaw: 0, pitch: 0 } };
  }

  if (animate && (state.velocity.yaw !== 0 || state.velocity.pitch !== 0)) {
    const decay = Math.exp(-INERTIA_DECAY * dt);
    const velocity = { yaw: state.velocity.yaw * decay, pitch: state.velocity.pitch * decay };
    const stopped = Math.abs(velocity.yaw) < SETTLED && Math.abs(velocity.pitch) < SETTLED;
    return {
      ...state,
      yaw: state.yaw + state.velocity.yaw * dt,
      pitch: clampPitch(state.pitch + state.velocity.pitch * dt),
      velocity: stopped ? { yaw: 0, pitch: 0 } : velocity,
    };
  }

  if (autoRotates(state, animate)) return { ...state, yaw: state.yaw + AUTO_ROTATE_SPEED * dt };
  return state;
}

export function autoRotates(state: GlobeMotion, animate: boolean): boolean {
  return animate && !state.interacted && !state.hovering && !state.dragging;
}

/** Nothing left to animate: an on-demand canvas can stop asking for frames. */
export function isGlobeSettled(state: GlobeMotion, animate: boolean): boolean {
  return (
    !state.dragging &&
    state.target === null &&
    state.velocity.yaw === 0 &&
    state.velocity.pitch === 0 &&
    !autoRotates(state, animate)
  );
}

export function beginGlobeDrag(state: GlobeMotion): GlobeMotion {
  return {
    ...state,
    dragging: true,
    interacted: true,
    target: null,
    velocity: { yaw: 0, pitch: 0 },
  };
}

/** Turns by `dYaw, dPitch` radians over `dt` seconds of pointer movement. */
export function dragGlobe(
  state: GlobeMotion,
  dYaw: number,
  dPitch: number,
  dt: number,
): GlobeMotion {
  const velocity =
    dt > 0 ? { yaw: dYaw / dt, pitch: dPitch / dt } : { yaw: state.velocity.yaw, pitch: 0 };
  return {
    ...state,
    yaw: state.yaw + dYaw,
    pitch: clampPitch(state.pitch + dPitch),
    velocity,
  };
}

/** Lets go: coasts with inertia when motion is allowed and the pointer was still moving. */
export function endGlobeDrag(state: GlobeMotion, animate: boolean, idleMs: number): GlobeMotion {
  const coast = animate && idleMs < 80;
  const cap = (v: number) => Math.max(-6, Math.min(6, v));
  return {
    ...state,
    dragging: false,
    velocity: coast
      ? { yaw: cap(state.velocity.yaw), pitch: cap(state.velocity.pitch) }
      : { yaw: 0, pitch: 0 },
  };
}

/** Turns the globe so `lat, lng` faces the viewer: eased, or at once under reduced motion. */
export function focusGlobe(
  state: GlobeMotion,
  lat: number,
  lng: number,
  animate: boolean,
): GlobeMotion {
  const goal = orientationFor(lat, lng);
  const target = { yaw: nearestAngle(state.yaw, goal.yaw), pitch: goal.pitch };
  const base = { ...state, interacted: true, velocity: { yaw: 0, pitch: 0 } };
  return animate ? { ...base, target } : { ...base, ...target, target: null };
}
