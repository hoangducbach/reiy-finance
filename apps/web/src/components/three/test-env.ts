import { vi } from 'vitest';

/** Browser stubs for the 3D components in jsdom (which has no WebGL or IntersectionObserver). */
export function stubBrowser({ reducedMotion = false }: { reducedMotion?: boolean } = {}) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query.includes('prefers-reduced-motion') ? reducedMotion : false,
      addEventListener: () => {},
      removeEventListener: () => {},
    })),
  );
  const observers: Array<(entries: Array<{ isIntersecting: boolean }>) => void> = [];
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: (entries: Array<{ isIntersecting: boolean }>) => void) {
        observers.push(callback);
      }
      observe() {}
      disconnect() {}
    },
  );
  return {
    /** Scrolls every observed box into (or out of) view. */
    setInView(isIntersecting: boolean) {
      for (const callback of observers) callback([{ isIntersecting }]);
    },
  };
}
