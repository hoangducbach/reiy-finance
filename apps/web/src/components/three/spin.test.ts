import { describe, expect, it } from 'vitest';
import {
  applyKey,
  beginDrag,
  dragBy,
  endDrag,
  isSpinSettled,
  KEY_PITCH_STEP,
  KEY_YAW_STEP,
  MAX_PITCH,
  nearestSnap,
  REST,
  rotationForKey,
  spinIntro,
  stepSpin,
  type SpinState,
} from './spin';

const animated = { snap: 2 * Math.PI, animate: true };
const reduced = { snap: 2 * Math.PI, animate: false };

function run(state: SpinState, seconds: number, options = animated): SpinState {
  let next = state;
  for (let t = 0; t < seconds; t += 1 / 60) next = stepSpin(next, 1 / 60, options);
  return next;
}

describe('rotationForKey', () => {
  it('maps the arrow keys and Home, and ignores other keys', () => {
    expect(rotationForKey('ArrowLeft')).toEqual({ yaw: -KEY_YAW_STEP, pitch: 0 });
    expect(rotationForKey('ArrowRight')).toEqual({ yaw: KEY_YAW_STEP, pitch: 0 });
    expect(rotationForKey('ArrowUp')).toEqual({ yaw: 0, pitch: -KEY_PITCH_STEP });
    expect(rotationForKey('ArrowDown')).toEqual({ yaw: 0, pitch: KEY_PITCH_STEP });
    expect(rotationForKey('Home')).toBe('reset');
    expect(rotationForKey('Tab')).toBeNull();
    expect(rotationForKey('Enter')).toBeNull();
  });
});

describe('applyKey', () => {
  it('steps the target angles and clamps the pitch', () => {
    const right = applyKey(REST, 'ArrowRight')!;
    expect(right.targetYaw).toBeCloseTo(KEY_YAW_STEP);

    let down = REST;
    for (let i = 0; i < 10; i++) down = applyKey(down, 'ArrowDown')!;
    expect(down.targetPitch).toBe(MAX_PITCH);
  });

  it('returns null for keys it does not handle, so the browser keeps them', () => {
    expect(applyKey(REST, 'Tab')).toBeNull();
  });

  it('Home turns back to the nearest front', () => {
    const turned = { ...REST, yaw: 2 * Math.PI + 0.5, targetYaw: 2 * Math.PI + 0.5, pitch: 0.3 };
    const reset = applyKey(turned, 'Home')!;
    expect(reset.targetYaw).toBeCloseTo(2 * Math.PI);
    expect(reset.targetPitch).toBe(0);
  });

  it('applies instantly under reduced motion', () => {
    const next = stepSpin(applyKey(REST, 'ArrowLeft')!, 1 / 60, reduced);
    expect(next.yaw).toBeCloseTo(-KEY_YAW_STEP);
    expect(isSpinSettled(next)).toBe(true);
  });

  it('eases towards the target with motion', () => {
    const first = stepSpin(applyKey(REST, 'ArrowRight')!, 1 / 60, animated);
    expect(first.yaw).toBeGreaterThan(0);
    expect(first.yaw).toBeLessThan(KEY_YAW_STEP);
    expect(isSpinSettled(run(first, 3))).toBe(true);
  });
});

describe('drag and fling', () => {
  it('follows the pointer while dragging and ignores frames', () => {
    const dragging = dragBy(beginDrag(REST), 0.5, 0.016);
    expect(dragging.yaw).toBe(0.5);
    expect(stepSpin(dragging, 1, animated)).toBe(dragging);
  });

  it('coasts after a fast release, then settles on the nearest readable face', () => {
    let state = beginDrag(REST);
    for (let i = 0; i < 5; i++) state = dragBy(state, 0.15, 0.016);
    state = endDrag(state, animated, 10);
    expect(state.velocity).toBeGreaterThan(1);
    const settled = run(state, 6);
    expect(isSpinSettled(settled)).toBe(true);
    expect(settled.yaw).toBeCloseTo(nearestSnap(settled.yaw, 2 * Math.PI));
  });

  it('does not fling when the pointer rested before the release', () => {
    let state = dragBy(beginDrag(REST), 0.4, 0.016);
    state = endDrag(state, animated, 300);
    expect(state.velocity).toBe(0);
    expect(state.targetYaw).toBe(0);
  });

  it('keeps the angle without inertia or snapping under reduced motion', () => {
    let state = dragBy(beginDrag(REST), 1, 0.016);
    state = endDrag(state, reduced, 0);
    expect(state.velocity).toBe(0);
    expect(stepSpin(state, 1 / 60, reduced).yaw).toBe(1);
  });
});

describe('spinIntro', () => {
  it('makes about one turn and ends facing front', () => {
    const settled = run(spinIntro(), 8);
    expect(isSpinSettled(settled)).toBe(true);
    expect(settled.yaw).toBeCloseTo(2 * Math.PI);
  });
});
