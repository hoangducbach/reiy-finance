// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GlassControl } from './glass';
import { stubLiquidGlass } from './test-glass';

beforeEach(() => {
  stubLiquidGlass();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const glassOf = (element: HTMLElement) =>
  element.closest<HTMLElement>('[data-slot="glass-control"]')!;

describe('GlassControl', () => {
  it('keeps the control inside reachable by role and name', () => {
    render(
      <GlassControl tone="bright">
        <button type="button">Confirm and sign</button>
      </GlassControl>,
    );
    const button = screen.getByRole('button', { name: 'Confirm and sign' });
    expect(glassOf(button).dataset.tone).toBe('bright');
  });

  it('outlines the glass while the control inside has keyboard focus', () => {
    render(
      <GlassControl>
        <button type="button">Pick</button>
      </GlassControl>,
    );
    const glass = glassOf(screen.getByRole('button', { name: 'Pick' }));
    expect(glass.className).toContain('has-focus-visible:outline-2');
    expect(glass.className).toContain('has-focus-visible:outline-offset-2');
  });

  it('leaves the outline to the controls when asked', () => {
    render(
      <GlassControl focusRing={false}>
        <button type="button">Pick</button>
      </GlassControl>,
    );
    const glass = glassOf(screen.getByRole('button', { name: 'Pick' }));
    expect(glass.className).not.toContain('has-focus-visible:outline');
  });

  it('uses token fills for the frosted and reduced-transparency fallbacks', () => {
    render(
      <GlassControl tone="bright">
        <button type="button">Go</button>
      </GlassControl>,
    );
    const glass = glassOf(screen.getByRole('button', { name: 'Go' }));
    // The vendored grey fallbacks are replaced: the surface stays blue-black or cold white.
    expect(glass.className).not.toMatch(/neutral-900|bg-white/);
    expect(glass.className).toContain('dark:bg-foreground/85');
    expect(glass.className).toContain(
      'dark:[@media(prefers-reduced-transparency:reduce)]:bg-primary',
    );
    expect(glass.className).toContain('text-primary-foreground');
  });

  it('takes the opaque fallback under prefers-reduced-transparency', async () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query.includes('prefers-reduced-transparency'),
        addEventListener: () => {},
        removeEventListener: () => {},
      })),
    );
    render(
      <GlassControl>
        <button type="button">Go</button>
      </GlassControl>,
    );
    const glass = glassOf(screen.getByRole('button', { name: 'Go' }));
    await vi.waitFor(() => expect(glass.style.backdropFilter).toBe('none'));
    expect(glass.className).toContain(
      'dark:[@media(prefers-reduced-transparency:reduce)]:bg-secondary',
    );
  });
});
