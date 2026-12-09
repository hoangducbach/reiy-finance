// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as MotionModule from 'motion/react';
import { TickerText, tickerTarget } from './ticker-text';

const motionPrefs = vi.hoisted(() => ({ reduced: false }));

vi.mock('motion/react', async (importOriginal) => ({
  ...(await importOriginal<typeof MotionModule>()),
  useReducedMotion: () => motionPrefs.reduced,
}));

/** jsdom has no IntersectionObserver; NumberTicker (motion's useInView) needs one. */
class NoopIntersectionObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
  takeRecords(): [] {
    return [];
  }
}

beforeEach(() => {
  motionPrefs.reduced = false;
  vi.stubGlobal('IntersectionObserver', NoopIntersectionObserver);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('tickerTarget', () => {
  it('counts only to a value that renders back to exactly the same text', () => {
    expect(tickerTarget('25')).toEqual({ value: 25, decimalPlaces: 0 });
    expect(tickerTarget('1,234.5')).toEqual({ value: 1234.5, decimalPlaces: 1 });
    expect(tickerTarget('297.07')).toEqual({ value: 297.07, decimalPlaces: 2 });
  });

  it('refuses text it could not reproduce exactly', () => {
    expect(tickerTarget('1234')).toBeNull(); // Intl would add a grouping comma
    expect(tickerTarget('−3')).toBeNull();
    expect(tickerTarget('$25')).toBeNull();
    expect(tickerTarget('9,007,199,254,740,993')).toBeNull(); // past float precision
    expect(tickerTarget('')).toBeNull();
  });
});

describe('TickerText', () => {
  it('keeps the exact string for screen readers and hides the animated copy', () => {
    render(<TickerText text="1,234.5" unit="USDC" />);

    expect(screen.getByText('1,234.5 USDC').className).toContain('sr-only');
    expect(screen.getByTestId('ticker').getAttribute('aria-hidden')).toBe('true');
  });

  it('renders plain text with reduced motion', () => {
    motionPrefs.reduced = true;
    render(<TickerText text="25" unit="USDC" />);

    expect(screen.getByText('25 USDC').className).not.toContain('sr-only');
    expect(screen.queryByTestId('ticker')).toBeNull();
  });

  it('renders plain text when the count could not land on the same string', () => {
    render(<TickerText text="1234" />);
    expect(screen.getByText('1234')).toBeTruthy();
    expect(screen.queryByTestId('ticker')).toBeNull();
  });
});
