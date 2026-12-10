import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectWebGL, resetWebGLDetection } from './webgl';

afterEach(() => resetWebGLDetection());

function fakeCanvas(context: unknown) {
  return () => ({ getContext: vi.fn(() => context) }) as unknown as HTMLCanvasElement;
}

describe('detectWebGL', () => {
  it('is false without a WebGL context', () => {
    expect(detectWebGL(fakeCanvas(null))).toBe(false);
  });

  it('is true with a context, releases the probe and caches the answer', () => {
    const loseContext = vi.fn();
    const create = vi.fn(fakeCanvas({ getExtension: () => ({ loseContext }) }));
    expect(detectWebGL(create)).toBe(true);
    expect(loseContext).toHaveBeenCalled();
    expect(detectWebGL(create)).toBe(true);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('is false when creating the context throws', () => {
    const create = () => {
      throw new Error('blocked');
    };
    expect(detectWebGL(create as never)).toBe(false);
  });
});
