import { describe, expect, it } from 'vitest';
import { pickPin } from './pick';

const PINS = [
  { id: 'a', x: 100, y: 100, visible: true },
  { id: 'b', x: 110, y: 100, visible: true },
  { id: 'c', x: 104, y: 100, visible: false },
];

describe('pickPin', () => {
  it('picks the nearest visible pin within the radius', () => {
    expect(pickPin(PINS, 103, 100, 16)).toBe('a');
    expect(pickPin(PINS, 108, 101, 16)).toBe('b');
  });

  it('ignores pins behind the globe and pins out of reach', () => {
    expect(pickPin([PINS[2]!], 104, 100, 16)).toBeNull();
    expect(pickPin(PINS, 200, 200, 16)).toBeNull();
  });
});
