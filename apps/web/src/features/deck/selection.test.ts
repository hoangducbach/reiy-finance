import { describe, expect, it } from 'vitest';
import { makeCommand } from '@/features/commands/testing';
import { resolveSelection, stepSelection } from './selection';

const [a, b, c] = ['a', 'b', 'c'].map((id) => makeCommand({ id }));
const all = [a!, b!, c!];

describe('resolveSelection', () => {
  it('starts on the first command and keeps a selection that is still there', () => {
    expect(resolveSelection(all, null, 0)).toBe(a);
    expect(resolveSelection(all, 'c', 0)).toBe(c);
    expect(resolveSelection([], 'a', 0)).toBeNull();
  });

  it('hands the stage to the command that took a removed one’s place', () => {
    expect(resolveSelection([a!, c!], 'b', 1)).toBe(c);
    expect(resolveSelection([a!], 'c', 2)).toBe(a);
  });
});

describe('stepSelection', () => {
  it('moves and stops at the ends', () => {
    expect(stepSelection(all, 'a', 1)).toBe(b);
    expect(stepSelection(all, 'c', 1)).toBe(c);
    expect(stepSelection(all, 'a', -1)).toBe(a);
    expect(stepSelection(all, 'gone', 1)).toBe(a);
  });
});
