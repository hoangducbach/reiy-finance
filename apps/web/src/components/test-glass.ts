import { vi } from 'vitest';

/** A ResizeObserver that never reports: jsdom has none, and it has no layout to report anyway. */
class NoopResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

/**
 * jsdom has no ResizeObserver, `CSS.supports` or SVG backdrop filters, which `LiquidGlass`
 * measures and probes on mount. This stubs the observer; without `CSS.supports` the glass takes
 * its frosted fallback, the path Safari and Firefox use. Call it in `beforeEach` and undo it with
 * `vi.unstubAllGlobals()`.
 */
export function stubLiquidGlass() {
  vi.stubGlobal('ResizeObserver', NoopResizeObserver);
}
