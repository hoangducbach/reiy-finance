import { describe, expect, it } from 'vitest';
import { latLngToVec3, nearestAngle, orientationFor, rotate, greatCircleArc } from './geo';
import {
  AUTO_ROTATE_SPEED,
  beginGlobeDrag,
  dragGlobe,
  endGlobeDrag,
  focusGlobe,
  initialMotion,
  isGlobeSettled,
  stepGlobe,
} from './motion';

const close = (a: number, b: number, digits = 6) => expect(a).toBeCloseTo(b, digits);

describe('geo', () => {
  it('turns any pin to the front of the globe', () => {
    for (const [lat, lng] of [
      [37.37, -121.97],
      [24.77, 121.01],
      [-33.9, 151.2],
    ] as const) {
      const [x, y, z] = rotate(latLngToVec3(lat, lng), orientationFor(lat, lng));
      close(x, 0);
      close(y, 0);
      close(z, 1);
    }
  });

  it('takes the short way round', () => {
    close(nearestAngle(0.1, 2 * Math.PI - 0.1), -0.1);
    close(nearestAngle(3, -3), 2 * Math.PI - 3);
  });

  it('lifts arcs off the surface between their ends', () => {
    const a = latLngToVec3(37, -122);
    const b = latLngToVec3(47, 8.5);
    const arc = greatCircleArc(a, b, 10, 0.2);
    expect(arc).toHaveLength(11);
    close(Math.hypot(...arc[0]!), 1);
    close(Math.hypot(...arc[10]!), 1);
    expect(Math.hypot(...arc[5]!)).toBeGreaterThan(1.1);
  });
});

describe('globe motion', () => {
  it('turns slowly on its own when motion is allowed', () => {
    const start = initialMotion();
    const next = stepGlobe(start, 1, true);
    close(next.yaw - start.yaw, AUTO_ROTATE_SPEED);
    expect(isGlobeSettled(start, true)).toBe(false);
  });

  it('never turns on its own under reduced motion', () => {
    const start = initialMotion();
    const next = stepGlobe(start, 10, false);
    expect(next.yaw).toBe(start.yaw);
    expect(isGlobeSettled(start, false)).toBe(true);
  });

  it('stops the idle turn while a pin is hovered and for good after an interaction', () => {
    const hovering = { ...initialMotion(), hovering: true };
    expect(stepGlobe(hovering, 1, true).yaw).toBe(hovering.yaw);

    const dragged = endGlobeDrag(beginGlobeDrag(initialMotion()), true, 500);
    expect(dragged.interacted).toBe(true);
    expect(stepGlobe(dragged, 1, true).yaw).toBe(dragged.yaw);
  });

  it('coasts after a fling only when motion is allowed', () => {
    const flung = dragGlobe(beginGlobeDrag(initialMotion()), 0.1, 0, 0.016);
    const coasting = endGlobeDrag(flung, true, 10);
    expect(stepGlobe(coasting, 0.016, true).yaw).toBeGreaterThan(coasting.yaw);

    const still = endGlobeDrag(flung, false, 10);
    expect(still.velocity).toEqual({ yaw: 0, pitch: 0 });
    expect(stepGlobe(still, 0.016, false).yaw).toBe(still.yaw);
  });

  it('clamps the tilt so the globe never flips over a pole', () => {
    const dragged = dragGlobe(beginGlobeDrag(initialMotion()), 0, 10, 0.016);
    expect(dragged.pitch).toBeLessThanOrEqual(1.1);
  });

  it('eases to a selected pin, or jumps there under reduced motion', () => {
    const goal = orientationFor(24.77, 121.01);

    const jumped = focusGlobe(initialMotion(), 24.77, 121.01, false);
    expect(jumped.target).toBeNull();
    close(nearestAngle(goal.yaw, jumped.yaw), goal.yaw);
    close(jumped.pitch, goal.pitch);

    let eased = focusGlobe(initialMotion(), 24.77, 121.01, true);
    expect(eased.target).not.toBeNull();
    const firstStep = stepGlobe(eased, 0.016, true);
    expect(Math.abs(firstStep.yaw - eased.target!.yaw)).toBeLessThan(
      Math.abs(eased.yaw - eased.target!.yaw),
    );
    for (let i = 0; i < 600 && eased.target; i += 1) eased = stepGlobe(eased, 0.016, true);
    expect(eased.target).toBeNull();
    close(eased.pitch, goal.pitch, 3);
    expect(isGlobeSettled(eased, true)).toBe(true);
  });
});
