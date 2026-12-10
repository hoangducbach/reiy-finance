// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as MotionModule from 'motion/react';
import { TokenCoinSlot } from './token-coin-slot';

const motionPrefs = vi.hoisted(() => ({ reduced: false }));
const coin = vi.hoisted(() => ({ props: vi.fn() }));

vi.mock('motion/react', async (importOriginal) => ({
  ...(await importOriginal<typeof MotionModule>()),
  useReducedMotion: () => motionPrefs.reduced,
}));

// The real coin lazy-loads three.js; these tests are about the light around it.
vi.mock('@/components/three/token-coin', () => ({
  TokenCoin: (props: Record<string, unknown>) => {
    coin.props(props);
    return <div data-testid="coin" />;
  },
}));

beforeEach(() => {
  motionPrefs.reduced = false;
  coin.props.mockClear();
});

afterEach(() => {
  cleanup();
});

const slot = (container: HTMLElement, name: string) =>
  container.querySelector<HTMLElement>(`[data-slot="${name}"]`);

describe('TokenCoinSlot', () => {
  it('puts a decorative pool of light behind the coin', () => {
    const { container } = render(<TokenCoinSlot symbol="SPYX" interactive />);
    const light = slot(container, 'token-coin-light')!;
    expect(light.getAttribute('aria-hidden')).toBe('true');
    expect(light.className).toContain('pointer-events-none');
    expect(light.className).toContain('-z-10');
    expect(slot(container, 'token-coin-glint')).toBeNull();
    // Interactive: the slot itself stays in the accessibility tree for the coin's own name.
    expect(slot(container, 'token-coin')!.getAttribute('aria-hidden')).toBeNull();
  });

  it('lights the success coin with a floor and a glint that fades in with the spin', () => {
    const { container } = render(<TokenCoinSlot symbol="SPYX" spinOnMount glint />);
    expect(coin.props).toHaveBeenCalledWith(expect.objectContaining({ spinOnMount: true }));
    const glint = slot(container, 'token-coin-glint')!;
    const floor = slot(container, 'token-coin-floor')!;
    expect(glint.getAttribute('aria-hidden')).toBe('true');
    expect(floor.getAttribute('aria-hidden')).toBe('true');
    expect(glint.dataset.motion).toBe('animated');
    expect(slot(container, 'token-coin')!.getAttribute('aria-hidden')).toBe('true');
  });

  it('shows the glint at once, without animation, under reduced motion', () => {
    motionPrefs.reduced = true;
    const { container } = render(<TokenCoinSlot symbol="SPYX" spinOnMount glint />);
    const glint = slot(container, 'token-coin-glint')!;
    expect(glint.dataset.motion).toBe('static');
    expect(glint.style.opacity).toBe('');
    expect(glint.style.transform).toBe('');
  });
});
