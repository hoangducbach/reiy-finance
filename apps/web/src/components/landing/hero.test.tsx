// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HeroCta } from './hero-cta';
import { HERO_FLIP_SENTENCE, HeroFlip } from './hero-flip';
import { COMMANDS_ANCHOR_ID } from './scroll-to-commands';
import { stubLandingBrowser } from './test-env';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('HeroFlip', () => {
  it('reads one static sentence and hides the flipping words', () => {
    stubLandingBrowser();
    render(<HeroFlip />);
    expect(screen.getByText(HERO_FLIP_SENTENCE)).toBeTruthy();
    expect(screen.getByTestId('hero-flip-visual').getAttribute('aria-hidden')).toBe('true');
  });

  it('keeps the first stock still under reduced motion', () => {
    stubLandingBrowser({ reducedMotion: true });
    render(<HeroFlip />);
    expect(screen.getByTestId('hero-flip-visual').textContent).toBe('Own NVIDIA on Solana.');
  });
});

describe('HeroCta', () => {
  it('links to the feed on this page and to the full deck', () => {
    stubLandingBrowser();
    render(<HeroCta />);
    expect(screen.getByRole('link', { name: 'See commands' }).getAttribute('href')).toBe(
      '#commands',
    );
    expect(screen.getByRole('link', { name: 'Open the deck' }).getAttribute('href')).toBe('/app');
  });

  it('scrolls to the feed and moves focus there', async () => {
    stubLandingBrowser({ reducedMotion: true });
    const target = document.createElement('div');
    target.id = COMMANDS_ANCHOR_ID;
    target.tabIndex = -1;
    const scrollIntoView = vi.fn();
    target.scrollIntoView = scrollIntoView;
    document.body.append(target);

    render(<HeroCta />);
    await userEvent.click(screen.getByRole('link', { name: 'See commands' }));

    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'auto', block: 'start' });
    expect(document.activeElement).toBe(target);
    target.remove();
  });
});
