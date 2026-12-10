// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import type * as MotionModule from 'motion/react';
import type { MotionValue } from 'motion/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const scrollY = vi.hoisted(() => ({
  current: null as MotionValue<number> | null,
}));

const navigation = vi.hoisted(() => ({ pathname: '/' }));

vi.mock('next/navigation', () => ({ usePathname: () => navigation.pathname }));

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
  navigation.pathname = '/';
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

  it('links Home and App and marks the current page', () => {
    navigation.pathname = '/app';
    render(<SiteHeader />);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    const home = within(nav).getByRole('link', { name: 'Home' });
    const app = within(nav).getByRole('link', { name: 'App' });
    expect(home.getAttribute('href')).toBe('/');
    expect(app.getAttribute('href')).toBe('/app');
    expect(app.getAttribute('aria-current')).toBe('page');
    expect(home.hasAttribute('aria-current')).toBe(false);
  });

  it('puts a centre slot in place of the tagline', () => {
    render(
      <SiteHeader wide>
        <div role="tablist" aria-label="Deck view" />
      </SiteHeader>,
    );
    expect(screen.getByRole('tablist', { name: 'Deck view' })).toBeTruthy();
    expect(screen.queryByText('[ Tokenized US stocks on Solana ]')).toBeNull();
  });

  it('keeps the reading width by default and the app width when wide', () => {
    const { rerender } = render(<SiteHeader />);
    const bar = () => screen.getByRole('banner').firstElementChild as HTMLElement;
    expect(bar().dataset.headerLayout).toBe('reading');
    expect(bar().className).toContain('max-w-5xl');

    rerender(<SiteHeader wide />);
    expect(bar().dataset.headerLayout).toBe('wide');
    expect(bar().className).toContain('max-w-[1440px]');
    expect(bar().className).not.toContain('lg:max-w-none');
  });

  it("spans the viewport on desktop with the glass panels' 20 px edge when full-bleed", () => {
    render(<SiteHeader wide fullBleed />);
    const bar = screen.getByRole('banner').firstElementChild as HTMLElement;
    expect(bar.dataset.headerLayout).toBe('full-bleed');
    expect(bar.className.split(' ')).toEqual(
      expect.arrayContaining(['lg:max-w-none', 'lg:px-5', 'px-5', 'md:px-8']),
    );
  });
});
