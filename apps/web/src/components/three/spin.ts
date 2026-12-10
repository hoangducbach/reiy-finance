/**
 * Pure rotation model for the draggable chrome objects: drag to spin, inertia that decays, a
 * settle back to a readable face, and keyboard steps. No three.js import, so it is cheap to test.
 */

export interface SpinState {
  /** Current rotation around the vertical axis, radians. */
  yaw: number;
  /** Current rotation around the horizontal axis, radians. */
  pitch: number;
  /** Where `yaw` eases to when it is not coasting. */
  targetYaw: number;
  /** Where `pitch` eases to. */
  targetPitch: number;
  /** Angular speed while coasting after a fling, radians per second. */
  velocity: number;
  dragging: boolean;
}

export interface SpinOptions {
  /**
   * Period of the readable rest angles: `2π` for a wordmark (front only), `π` for a coin (a face
   * on each side). `null` keeps the object where it stops.
   */
  snap: number | null;
  /** False under `prefers-reduced-motion`: no inertia, no easing, instant steps. */
  animate: boolean;
}

export const KEY_YAW_STEP = Math.PI / 12; // 15°
export const KEY_PITCH_STEP = Math.PI / 18; // 10°
export const MAX_PITCH = Math.PI / 6; // 30°
/** Below this speed a fling stops coasting and settles. */
export const MIN_VELOCITY = 0.4;
const MAX_VELOCITY = 18;
/** Exponential decay rate of the fling speed, per second. */
export const DAMPING = 2.5;
/** Exponential approach rate towards the target angles, per second. */
const EASE = 6;
/** A release this long after the last move is a drop, not a fling. */
const FLING_WINDOW_MS = 80;
const EPSILON = 1e-4;

export const REST: SpinState = {
  yaw: 0,
  pitch: 0,
  targetYaw: 0,
  targetPitch: 0,
  velocity: 0,
  dragging: false,
};

/** A state that makes about one full turn before it settles: the "spin on mount" entrance. */
export function spinIntro(turns = 1): SpinState {
  return { ...REST, velocity: turns * 2 * Math.PI * DAMPING + MIN_VELOCITY };
}

export function nearestSnap(angle: number, period: number): number {
  return Math.round(angle / period) * period;
}

export type KeyRotation = { yaw: number; pitch: number } | 'reset';

/** What a key press does, or `null` when the key is not ours (let the browser handle it). */
export function rotationForKey(key: string): KeyRotation | null {
  switch (key) {
    case 'ArrowLeft':
      return { yaw: -KEY_YAW_STEP, pitch: 0 };
    case 'ArrowRight':
      return { yaw: KEY_YAW_STEP, pitch: 0 };
    case 'ArrowUp':
      return { yaw: 0, pitch: -KEY_PITCH_STEP };
    case 'ArrowDown':
      return { yaw: 0, pitch: KEY_PITCH_STEP };
    case 'Home':
      return 'reset';
    default:
      return null;
  }
}

/** Applies a key press; `null` when the key is not handled. */
export function applyKey(state: SpinState, key: string): SpinState | null {
  const rotation = rotationForKey(key);
  if (rotation === null) return null;
  if (rotation === 'reset') {
    return {
      ...state,
      velocity: 0,
      dragging: false,
      targetYaw: nearestSnap(state.yaw, 2 * Math.PI),
      targetPitch: 0,
    };
  }
  return {
    ...state,
    velocity: 0,
    dragging: false,
    targetYaw: state.targetYaw + rotation.yaw,
    targetPitch: clamp(state.targetPitch + rotation.pitch, -MAX_PITCH, MAX_PITCH),
  };
}

export function beginDrag(state: SpinState): SpinState {
  return { ...state, dragging: true, velocity: 0, targetYaw: state.yaw };
}

/** Moves the object with the pointer and tracks the fling speed. `dt` in seconds. */
export function dragBy(state: SpinState, deltaYaw: number, dt: number): SpinState {
  const yaw = state.yaw + deltaYaw;
  const instant = dt > 0 ? deltaYaw / dt : state.velocity;
  // Smooth the speed so one jittery pointer event does not decide the fling.
  const velocity = clamp(0.6 * instant + 0.4 * state.velocity, -MAX_VELOCITY, MAX_VELOCITY);
  return { ...state, yaw, targetYaw: yaw, velocity };
}

export function endDrag(
  state: SpinState,
  options: SpinOptions,
  msSinceLastMove: number,
): SpinState {
  const fling = options.animate && msSinceLastMove <= FLING_WINDOW_MS ? state.velocity : 0;
  if (Math.abs(fling) > MIN_VELOCITY) return { ...state, dragging: false, velocity: fling };
  return {
    ...state,
    dragging: false,
    velocity: 0,
    targetYaw: options.animate && options.snap ? nearestSnap(state.yaw, options.snap) : state.yaw,
  };
}

/** Advances the model by `dt` seconds. Returns the same object when nothing changes. */
export function stepSpin(state: SpinState, dt: number, options: SpinOptions): SpinState {
  if (state.dragging) return state;
  if (!options.animate) {
    if (isSpinSettled(state)) return state;
    return {
      ...state,
      yaw: state.targetYaw,
      pitch: state.targetPitch,
      velocity: 0,
    };
  }

  let { yaw, velocity, targetYaw } = state;
  if (Math.abs(velocity) > MIN_VELOCITY) {
    yaw += velocity * dt;
    velocity *= Math.exp(-DAMPING * dt);
    targetYaw = yaw;
    if (Math.abs(velocity) <= MIN_VELOCITY) {
      velocity = 0;
      targetYaw = options.snap ? nearestSnap(yaw, options.snap) : yaw;
    }
  } else {
    velocity = 0;
    yaw = approach(yaw, targetYaw, dt);
  }
  const pitch = approach(state.pitch, state.targetPitch, dt);
  return { ...state, yaw, pitch, targetYaw, velocity };
}

/** True when the object is at rest, so a demand frameloop can stop rendering. */
export function isSpinSettled(state: SpinState): boolean {
  return (
    !state.dragging &&
    state.velocity === 0 &&
    state.yaw === state.targetYaw &&
    state.pitch === state.targetPitch
  );
}

function approach(value: number, target: number, dt: number): number {
  const next = target + (value - target) * Math.exp(-EASE * dt);
  return Math.abs(next - target) < EPSILON ? target : next;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
