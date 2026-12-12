// @vitest-environment jsdom
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LandingSmoothScroll, SNAP_SECTION_ATTR } from './smooth-scroll';
import { stubLandingBrowser } from './test-env';

const lenis = vi.hoisted(() => ({
  instances: [] as { options: unknown; destroy: ReturnType<typeof vi.fn> }[],
  snaps: [] as {
    options: unknown;
    elements: HTMLElement[];
    destroy: ReturnType<typeof vi.fn>;
  }[],
}));

vi.mock('lenis', () => ({
  default: class {
    destroy = vi.fn();
    constructor(options: unknown) {
      lenis.instances.push({ options, destroy: this.destroy });
    }
  },
}));
vi.mock('lenis/snap', () => ({
  default: class {
    destroy = vi.fn();
    elements: HTMLElement[] = [];
    constructor(_lenis: unknown, options: unknown) {
      lenis.snaps.push({ options, elements: this.elements, destroy: this.destroy });
    }
    addElements(elements: HTMLElement[]) {
      this.elements.push(...elements);
    }
  },
}));
vi.mock('lenis/dist/lenis.css', () => ({}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  lenis.instances.length = 0;
  lenis.snaps.length = 0;
  document.body.innerHTML = '';
});

describe('LandingSmoothScroll', () => {
  it('smooths the wheel and snaps to marked sections by proximity, then cleans up', async () => {
    stubLandingBrowser();
    const section = document.createElement('section');
    section.setAttribute(SNAP_SECTION_ATTR, '');
    document.body.append(section);

    const { unmount } = render(<LandingSmoothScroll />);
    await waitFor(() => expect(lenis.snaps).toHaveLength(1));
    expect(lenis.snaps[0]?.options).toMatchObject({ type: 'proximity' });
    expect(lenis.snaps[0]?.elements).toEqual([section]);

    unmount();
    expect(lenis.snaps[0]?.destroy).toHaveBeenCalled();
    expect(lenis.instances[0]?.destroy).toHaveBeenCalled();
  });

  it('leaves native scrolling alone under reduced motion', async () => {
    stubLandingBrowser({ reducedMotion: true });
    render(<LandingSmoothScroll />);
    // Give a would-be dynamic import time to resolve.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(lenis.instances).toHaveLength(0);
  });
});
