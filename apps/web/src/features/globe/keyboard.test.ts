import { describe, expect, it } from 'vitest';
import { cyclePin } from './keyboard';

describe('cyclePin', () => {
  it('starts at the west end going east and at the east end going west', () => {
    expect(cyclePin('ArrowRight', null, 5)).toBe(0);
    expect(cyclePin('ArrowDown', null, 5)).toBe(0);
    expect(cyclePin('ArrowLeft', null, 5)).toBe(4);
    expect(cyclePin('ArrowUp', null, 5)).toBe(4);
  });

  it('steps and wraps around both ends', () => {
    expect(cyclePin('ArrowRight', 1, 5)).toBe(2);
    expect(cyclePin('ArrowRight', 4, 5)).toBe(0);
    expect(cyclePin('ArrowLeft', 0, 5)).toBe(4);
  });

  it('jumps to the ends with Home and End', () => {
    expect(cyclePin('Home', 3, 5)).toBe(0);
    expect(cyclePin('End', 0, 5)).toBe(4);
  });

  it('ignores other keys and empty globes', () => {
    expect(cyclePin('Tab', 1, 5)).toBeNull();
    expect(cyclePin('a', 1, 5)).toBeNull();
    expect(cyclePin('ArrowRight', null, 0)).toBeNull();
  });
});
