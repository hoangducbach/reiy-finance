import { vi } from 'vitest';
import { stubLiquidGlass } from '@/components/test-glass';

/** Reports every observed element as fully in view at once, so view-triggered motion plays. */
class InViewObserver {
  constructor(private readonly callback: IntersectionObserverCallback) {}
  observe(target: Element): void {
    const rect = target.getBoundingClientRect();
    // Async, like the browser: callers may still be setting up when observe() returns.
    queueMicrotask(() =>
      this.callback(
        [
          {
            target,
            isIntersecting: true,
            intersectionRatio: 1,
            boundingClientRect: rect,
            intersectionRect: rect,
            rootBounds: null,
            time: 0,
          },
        ],
        this as unknown as IntersectionObserver,
      ),
    );
  }
  unobserve(): void {}
  disconnect(): void {}
  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }
}

/**
 * jsdom has no IntersectionObserver, ResizeObserver or matchMedia. Stubs them for the landing
 * tests: everything is in view, and `prefers-reduced-motion` matches when `reducedMotion` is set.
 * Undo with `vi.unstubAllGlobals()`.
 */
export function stubLandingBrowser({ reducedMotion = false }: { reducedMotion?: boolean } = {}) {
  stubLiquidGlass();
  vi.stubGlobal('IntersectionObserver', InViewObserver);
  vi.stubGlobal(
    'matchMedia',
    (query: string): MediaQueryList =>
      ({
        matches: reducedMotion && query.includes('prefers-reduced-motion: reduce'),
        media: query,
        onchange: null,
        addEventListener() {},
        removeEventListener() {},
        addListener() {},
        removeListener() {},
        dispatchEvent: () => false,
      }) as MediaQueryList,
  );
}
