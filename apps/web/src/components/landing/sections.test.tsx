// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FinalCta } from './final-cta';
import { HowItWorks, STEPS } from './how-it-works';
import { stubLandingBrowser } from './test-env';
import { FEATURES, WhyReiy } from './why-reiy';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('WhyReiy', () => {
  it('has a section heading and one h3 per tile, with decorative drawings', () => {
    stubLandingBrowser();
    const { container } = render(<WhyReiy />);
    expect(
      screen.getByRole('heading', { level: 2, name: 'Built so the next trade is obvious.' }),
    ).toBeTruthy();
    expect(
      screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent),
    ).toEqual(FEATURES.map((feature) => feature.title));
    const drawings = container.querySelectorAll('[data-slot="line-art"]');
    expect(drawings).toHaveLength(FEATURES.length);
    for (const svg of drawings) expect(svg.getAttribute('aria-hidden')).toBe('true');
    // Ambient loops keep every tile alive after it draws.
    for (const svg of drawings) {
      expect(
        svg.querySelector(
          '[data-slot="line-art-travel"],[data-slot="line-art-pulse"],[data-slot="line-art-swing"]',
        ),
      ).not.toBeNull();
    }
  });

  it('shows the heading words and drawings still under reduced motion', () => {
    stubLandingBrowser({ reducedMotion: true });
    const { container } = render(<WhyReiy />);
    expect(screen.getByTestId('why-reiy-heading-visual').textContent).toBe(
      'Built so the next trade is obvious.',
    );
    for (const svg of container.querySelectorAll('[data-slot="line-art"]')) {
      expect(svg.getAttribute('data-instant')).toBe('true');
    }
    expect(
      container.querySelector('[data-slot="line-art-travel"],[data-slot="line-art-pulse"]'),
    ).toBeNull();
    expect(container.querySelector('[data-slot="line-art-swing"]')).toBeNull();
  });
});

describe('HowItWorks', () => {
  it('is an ordered list of three named steps', () => {
    stubLandingBrowser();
    render(<HowItWorks />);
    const list = screen.getByRole('list');
    expect(list.tagName).toBe('OL');
    expect(
      within(list)
        .getAllByRole('heading', { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(STEPS.map((step, index) => `Step ${index + 1}: ${step.title}`));
  });
});

describe('FinalCta', () => {
  it.each([false, true])('links to the feed and the deck (reduced motion: %s)', (reducedMotion) => {
    stubLandingBrowser({ reducedMotion });
    render(<FinalCta />);
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(
      'Your first US stock on Solana is $10 away.',
    );
    expect(screen.getByRole('link', { name: 'Start with $10' }).getAttribute('href')).toBe(
      '#commands',
    );
    expect(screen.getByRole('link', { name: 'Open the deck' }).getAttribute('href')).toBe('/app');
  });
});
