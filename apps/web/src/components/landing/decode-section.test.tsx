// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DECODE_ROWS, DECODE_STEP_MS, DecodeSection } from './decode-section';
import { stubLandingBrowser } from './test-env';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function readRows() {
  const list = document.querySelector('dl')!;
  const terms = within(list).getAllByRole('term');
  const definitions = within(list).getAllByRole('definition');
  return terms.map((term, index) => [
    term.textContent,
    // What assistive tech reads: the hidden scramble is skipped.
    Array.from(definitions[index]!.querySelectorAll('.sr-only'))
      .map((node) => node.textContent)
      .join(''),
  ]);
}

describe('DecodeSection', () => {
  it('has its heading and four readable rows before and during the animation', () => {
    stubLandingBrowser();
    vi.useFakeTimers();
    render(<DecodeSection />);

    expect(
      screen.getByRole('heading', { level: 2, name: 'Before you sign, Reiy decodes the token.' }),
    ).toBeTruthy();
    expect(readRows()).toEqual([
      ['Pausable', 'OK: not paused'],
      ['Scaled UI multiplier', 'OK: stable'],
      ['Permanent delegate', 'Note: present — issuer can move tokens'],
      ['Transfer hook', 'OK: none'],
    ]);
    for (const visual of screen.getAllByTestId('decode-visual')) {
      expect(visual.getAttribute('aria-hidden')).toBe('true');
    }
  });

  it('reveals the rows one after another once in view', async () => {
    stubLandingBrowser();
    vi.useFakeTimers();
    render(<DecodeSection />);
    const revealed = () =>
      screen.getAllByTestId('decode-row').filter((row) => row.dataset.revealed === 'true').length;

    // The in-view report arrives as a microtask, like the browser's.
    await act(async () => {
      await Promise.resolve();
    });
    act(() => vi.advanceTimersByTime(0));
    expect(revealed()).toBe(1);
    act(() => vi.advanceTimersByTime(DECODE_STEP_MS));
    expect(revealed()).toBe(2);
    act(() => vi.advanceTimersByTime(DECODE_STEP_MS));
    act(() => vi.advanceTimersByTime(DECODE_STEP_MS));
    expect(revealed()).toBe(DECODE_ROWS.length);
  });

  it('shows the final words at once under reduced motion', () => {
    stubLandingBrowser({ reducedMotion: true });
    render(<DecodeSection />);
    expect(screen.getAllByTestId('decode-visual').map((node) => node.textContent)).toEqual(
      DECODE_ROWS.map((row) => row.value),
    );
  });
});
