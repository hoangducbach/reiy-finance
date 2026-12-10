// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import type * as MotionModule from 'motion/react';
import type { MotionValue } from 'motion/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const scrollY = vi.hoisted(() => ({
  current: null as MotionValue<number> | null,
}));

vi.mock('motion/react', async (importOriginal) => {
  const actual: typeof MotionModule = await importOriginal();
  return {
    ...actual,
    useScroll: () => {
      scrollY.current ??= actual.motionValue(0);
      return { scrollY: scrollY.current };
    },
  };
});

// The wallet button needs the wallet session; the header test only cares about its surface.
vi.mock('@/features/wallet/components/wallet-button', () => ({
  WalletButton: () => <button type="button">Wallet</button>,
}));

const { SiteHeader, HEADER_GLASS_AFTER_PX } = await import('./site-header');

afterEach(() => {
  cleanup();
  scrollY.current = null;
});

describe('SiteHeader', () => {
  it('is transparent at the top and turns to glass once content scrolls under it', () => {
    render(<SiteHeader />);
    const header = screen.getByRole('banner');
    expect(header.dataset.glass).toBe('false');
    expect(header.className).toContain('bg-transparent');

    act(() => scrollY.current!.set(HEADER_GLASS_AFTER_PX + 1));
    expect(header.dataset.glass).toBe('true');
    expect(header.className).toContain('backdrop-blur-xl');

    act(() => scrollY.current!.set(0));
    expect(header.dataset.glass).toBe('false');
  });
});
