// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as MotionModule from 'motion/react';
import { TradeBackdrop } from './trade-backdrop';

const motionPrefs = vi.hoisted(() => ({ reduced: false }));

vi.mock('motion/react', async (importOriginal) => ({
  ...(await importOriginal<typeof MotionModule>()),
  useReducedMotion: () => motionPrefs.reduced,
}));

beforeEach(() => {
  motionPrefs.reduced = false;
});

afterEach(() => {
  cleanup();
});

function backdrop(container: HTMLElement): HTMLElement {
  return container.querySelector<HTMLElement>('[data-slot="trade-backdrop"]')!;
}

describe('TradeBackdrop', () => {
  it('is decorative: hidden from assistive tech and never catches the pointer', () => {
    const { container } = render(<TradeBackdrop rays />);
    const root = backdrop(container);
    expect(root.getAttribute('aria-hidden')).toBe('true');
    expect(root.className).toContain('pointer-events-none');
    expect(root.className).toContain('-z-10');
    expect(root.textContent).toBe('');
  });

  it('lights the pure dark background with shaped gradients, not one linear fill', () => {
    const { container } = render(<TradeBackdrop />);
    const root = backdrop(container);
    expect(root.className).toContain('bg-background');
    const layers = [...root.children].map((layer) => layer.className).join(' ');
    expect(layers).toContain('radial-gradient(85%_55%_at_0%_0%');
    expect(layers).toContain('conic-gradient(');
    expect(layers).toContain('radial-gradient(70%_40%_at_100%_100%');
    expect(layers).toContain('radial-gradient(closest-side,transparent_93%');
    expect(layers).not.toContain('linear-gradient');
    expect(layers).toContain('var(--glow)');
  });

  it('adds light rays only when asked and motion is allowed', () => {
    const { container, rerender } = render(<TradeBackdrop />);
    expect(container.querySelector('[data-slot="trade-backdrop-rays"]')).toBeNull();

    rerender(<TradeBackdrop rays />);
    expect(container.querySelector('[data-slot="trade-backdrop-rays"]')).not.toBeNull();
  });

  it('stays static under reduced motion: no rays', () => {
    motionPrefs.reduced = true;
    const { container } = render(<TradeBackdrop rays />);
    expect(container.querySelector('[data-slot="trade-backdrop-rays"]')).toBeNull();
    expect(backdrop(container).children.length).toBe(4);
  });
});
